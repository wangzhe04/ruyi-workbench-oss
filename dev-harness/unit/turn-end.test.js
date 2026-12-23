'use strict';
// The end of a turn, the same scripted turn in all three engines (lib/turn-end-fixture.js): what is written, in which order,
// and what the page, the task record, the hooks and the log are told. Where an engine differs on purpose it is named here
// with the reason. Anything else that differs is a defect.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ENGINES, ANSWER, startEngines } = require('../lib/turn-end-fixture');

let engines, app;
before(async () => { engines = await startEngines(['HyperLinkThreads']); app = engines.app; });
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
const order = turn => steps(turn).map(([step, detail]) => step === 'bumpMissionChangeSeq' ? step + ' ' + detail.type : step);
const reply = turn => turn.session.messages.findLast(m => m.role === 'assistant');

// Who answered. The page draws the badge of a message from it.
const SELF = {
  provider: { engine: 'openai', providerId: 'fake', providerLabel: 'Fake', model: 'fake-model' },
  claude: { engine: 'claude', agentCliType: 'claude', agentCliLabel: 'Claude Code', model: '' },
  kimi: { engine: 'claude', agentCliType: 'kimi', agentCliLabel: 'Kimi Code', model: 'kimi-code/k3-256k' },
};
const SOURCE = { provider: 'provider:fake', claude: 'claude-cli', kimi: 'kimi-acp' };
const SAID = {
  ok: () => ANSWER, stop: () => '',
  fail: engine => ({ provider: '[Fake 请求失败] HTTP 400: {"error":{"message":"The account has no access."}}', claude: 'Claude Code CLI wrote only stderr:\nThe account has no access.', kimi: 'Kimi Code ACP 调用失败：\nThe account has no access.' })[engine],
};
const ERROR = { provider: 'HTTP 400: {"error":{"message":"The account has no access."}}', claude: 'The account has no access.', kimi: 'The account has no access.' };
const CLASS = { provider: 'provider_error', claude: 'claude_cli_error', kimi: 'kimi_acp_error' };
// Only a program has an exit code. The number after a stop comes from the system.
const EXIT = { provider: {}, claude: { ok: 0, fail: 3, stop: '*' }, kimi: { ok: 0, fail: 1, stop: 1 } };
const exit = (engine, end) => EXIT[engine][end] === undefined ? {} : { exitCode: EXIT[engine][end] };
const seen = (value, engine, end) => EXIT[engine][end] === '*' && Object.hasOwn(value, 'exitCode') ? { ...value, exitCode: '*' } : value;

for (const end of ['ok', 'fail', 'stop']) for (const engine of ENGINES) test(`${end}: what a turn of ${engine} leaves behind`, async () => {
  const turn = await engines.run(engine, { session: await thread(engine), end }), ok = end === 'ok', aborted = end === 'stop';
  const failure = end === 'fail' ? { errorClass: CLASS[engine] } : {}, ids = { sessionId: '*', traceId: '*' };
  // Kimi Code books nothing: its plan is not paid by the token. Claude Code gives no numbers when it fails.
  const booked = engine === 'provider' || engine === 'claude' && ok;
  const notices = ['event turn_summary', 'event process'], told = ['bumpMissionChangeSeq ' + (end === 'fail' ? 'failure' : 'progress'), ...(booked ? ['bumpMissionChangeSeq budget'] : []), ...(end === 'fail' ? ['onError'] : []), 'onTurnEnd', 'log'];
  assert.deepEqual(order(turn), ['reconcileWorkspaceTurnBaseline', 'buildTurnSummary', 'capture', 'saveTurnFinalSession', 'thread.done', ...(booked ? ['appendUsageLedger'] : []),
    ...(engine === 'provider' ? [...notices, ...told] : [...told, ...notices]), 'event result', 'outcome']);

  const text = SAID[end](engine), message = plain(reply(turn)), summary = message.turnSummary;
  assert.deepEqual(seen(without(message, 'toolCalls', 'segments', 'turnSummary', 'usage', 'memoryCheck'), engine, end),
    { role: 'assistant', content: text, turnSeq: 1, traceId: '*', createdAt: '*', source: aborted ? 'aborted' : SOURCE[engine], ...SELF[engine], ...exit(engine, end) });
  assert.equal(message.toolCalls.length, 1); assert.equal(message.memoryCheck.checked, true);
  // A failure of a provider has a segment of its own, so that it is still drawn as one after a reload.
  assert.deepEqual(message.segments.map(row => [row.type, row.status || row.text]), [['tool', 'done'], ...(ok ? [['text', ANSWER]] : end === 'fail' && engine === 'provider' ? [['error', text]] : [])]);
  assert.deepEqual(without(summary, 'deliveryEvidence', 'commands', 'irreversible'), { turnSeq: 1, artifacts: [{ path: 'report.md', kind: 'md' }],
    // Only a tool of the workbench keeps the text from before, so only its change can be taken back.
    filesChanged: [{ path: 'report.md', op: 'create', revertible: engine === 'provider', entrySeq: 0 }] });
  assert.deepEqual([summary.deliveryEvidence.schema, summary.deliveryEvidence.files.map(f => f.name), summary.deliveryEvidence.checks.map(c => c.id)], [1, ['report.md'], ['write']]);
  assert.deepEqual([turn.session.title, turn.session.summary], ['Write the report.', text.replace(/\s+/g, ' ')]);

  assert.deepEqual(of(turn, 'thread.done'), [{ sessionId: '*', summary: turn.session.summary }]);
  assert.deepEqual(of(turn, 'bumpMissionChangeSeq')[0], { type: end === 'fail' ? 'failure' : 'progress', cursor: { turnSeq: 1, engine: SELF[engine].engine },
    detail: { ok, aborted, errorClass: failure.errorClass || '', filesChanged: 1, artifacts: 1, commands: summary.commands } });
  const model = SELF[engine].model || 'default', who = { engine: SELF[engine].engine, ...(engine === 'provider' ? { providerId: 'fake' } : {}), model, turnSeq: 1, ...ids };
  assert.deepEqual(of(turn, 'onError'), end === 'fail' ? [{ phase: 'onError', ...who, ...exit(engine, end), ...failure, error: ERROR[engine], ...(engine === 'provider' ? { aborted } : {}) }] : []);
  assert.deepEqual(of(turn, 'onTurnEnd').map(row => seen(without(row, 'usage'), engine, end)), [{ phase: 'onTurnEnd', ...who, ok, aborted, ...exit(engine, end), durationMs: '*', replyLength: text.length, toolCalls: 1, ...(engine === 'provider' ? failure : {}) }]);
  assert.deepEqual(of(turn, 'log').map(row => seen(row, engine, end)), [{ kind: 'turn_end', ...ids, turnSeq: 1, engine: SELF[engine].engine, ok, aborted, ...exit(engine, end), durationMs: '*', replyLen: text.length, tools: 1,
    ...(engine === 'provider' ? { provider: 'fake', ...failure } : {}), ...(engine === 'kimi' ? { agentDriver: 'kimi-acp' } : {}) }]);
  assert.deepEqual(of(turn, 'event process'), [{ type: 'process', state: aborted ? 'stopped' : 'idle', traceId: '*' }]);
  assert.deepEqual(of(turn, 'event turn_summary'), [{ type: 'turn_summary', ...summary, traceId: '*' }]);
  assert.deepEqual(of(turn, 'event result').map(row => seen(row, engine, end)), [{ type: 'result', ok, aborted, ...exit(engine, end), ...(end === 'fail' ? { error: ERROR[engine] } : {}), ...(engine === 'provider' ? failure : {}), traceId: '*' }]);
  assert.deepEqual(plain(turn.session.stewardLastTurn), { seq: 1, ok, aborted, errorClass: engine === 'provider' && failure.errorClass || '', at: '*', todosStartSig: '*' });
});

test('what the user changed while the turn ran is kept, and the turn writes the rest', async () => {
  for (const engine of ENGINES) {
    const step = { content: 'From the page', status: 'pending' };
    const turn = await engines.run(engine, { session: await thread(engine), atGate: id => app.mutateSession(id, session => {
      Object.assign(session, { memories: [{ id: 'm1', scope: 'global' }], memoriesExplicit: true, memoryExclusions: [{ id: 'm2', scope: 'global' }], todos: [step] });
      session.skills = ['a-skill'];
      session.mission = app.normalizeMission({ constraints: ['No tables'] }, session.mission); session.mission.changeSeq += 5;
    }) });
    const { memories, memoriesExplicit, memoryExclusions, skills, todos, mission, messages } = turn.session;
    assert.deepEqual([memories.map(m => m.id), memoriesExplicit, memoryExclusions.map(m => m.id), skills.map(s => s.id), mission.constraints], [['m1'], true, ['m2'], ['a-skill'], ['No tables']], engine);
    assert.equal(messages.at(-1).role === 'system' ? messages.at(-2).content : messages.at(-1).content, ANSWER);
    // A provider turn writes its plan in this process, into the very conversation it saves. The other two write it to disk from a process of their own.
    assert.deepEqual(todos.map(t => t.content), engine === 'provider' ? [] : ['From the page'], engine);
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
    assert.deepEqual([of(turn, 'thread.done').length, order(turn).filter(step => /progress|failure/.test(step)).length, of(turn, 'appendUsageLedger').length], [0, 0, engine === 'kimi' ? 0 : 1], engine);
    assert.equal(of(turn, 'event result')[0].superseded, engine === 'provider' ? true : undefined, engine);
    assert.equal(turn.session.stewardLastTurn?.seq, engine === 'provider' ? undefined : 1, engine);
  }
});

test('the works that the thread heard of stand in the summary', async () => {
  const module = { id: 'motion', makes: () => true }, run = 'ab'.repeat(16);
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { atGate: id => app.HyperLinkThreads.result({ session: { id }, turnSeq: 1 }, module, { run, profile: 'motion', jobId: 'job-1', operation: 'motion_compose', state: 'running' }) });
    assert.deepEqual(reply(turn).turnSummary.works, [{ run, component: 'motion', title: 'motion_compose', state: 'running' }], engine);
  }
});

test('a turn that cannot start says why, and ends once', async () => {
  const missing = path.join(engines.root, 'no-such-program.cjs'), config = { claude: { claudePath: missing }, kimi: { kimiPath: missing },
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
      assert.deepEqual(without(message, 'content', 'traceId'), { role: 'assistant', source: 'fallback', createdAt: '*', segments: [{ id: 'segment-1', type: 'text', text: message.content }] }, engine);
      assert.deepEqual(of(turn, 'event result'), [engine === 'provider' ? { type: 'result', ok: false, reason: why, errorClass: why, traceId: '*' } : { type: 'result', ok: false, reason: 'claude_not_found', code: 'cli-missing', traceId: '*' }], engine);
      assert.deepEqual(turn.events.filter(e => e.type === 'assistant_delta').map(e => e.text), [reply(turn).content], engine);
    } finally { engines.state.config = {}; }
  }
});
