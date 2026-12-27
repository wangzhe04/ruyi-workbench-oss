'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { releaseEnvironment } = require('../lib/release-checks');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'turn-preparation-'));
const saved = process.env;
process.env = releaseEnvironment(path.join(root, 'home'), path.join(root, 'data'));
const app = loadServerInternals(['runOpenAiTurn', 'TurnParts', 'flushWorkbenchLogs'], { withEval: true });
after(async () => {
  await app.flushWorkbenchLogs();
  process.env = saved;
  fs.rmSync(root, { recursive: true, force: true });
});

// Stop at the first refusal. The role lookup rejects while the capability check is still pending.
const trace = [];
app.__eval(`record => {
  ThreadWorkspace.membership = async () => null;
  softwareEngineeringTaskProfile = () => ({ relevant: false });
  registerSessionExecutionChild = () => {};
  journalRevertNoticesPeek = async () => [{ seq: 7, turnSeq: 1 }, { seq: 9, turnSeq: 2 }];
  journalRevertNoticesAck = async (id, seqs) => record(['ack', ...seqs]);
  saveSession = async (s, opts) => {
    record(['save', opts.mergeMissionFromDisk, s.turnSeq, s.messages.length, s.providerHistoryCursor]);
    if (s.id === 'sess_unsaved') throw new Error('save failed');
  };
  capabilitiesForSessionTurn = async () => { record('caps'); await new Promise(resolve => setImmediate(resolve)); return {}; };
  getAgentRoleLibrary = async (_, config) => { record('roles'); if (config.permissionMode === 'plan') return []; throw new Error('roles failed'); };
  readProjectMemory = async () => { record('memory'); return null; };
  loadAllPlaybooks = async () => { record('playbooks'); return []; };
  resolveEnabledSkillEntries = async s => {
    record('skills');
    if (s.id === 'sess_skills') throw Object.assign(new Error('skills failed'), { code: 'work_data.read_failed' });
    return [];
  };
  collectBridgedToolsForTurn = async () => { record('bridge'); return { tools: [], route: {} }; };
  buildOpenAiTools = () => { record('native'); return [{ function: { name: 'scratchpad_write' } }]; };
  createToolLoadingState = (_c, _m, _a, tools) => ({ current: () => tools, frozenNames: () => ['scratchpad_write'] });
  TurnParts.createTurnPrompt = async p => {
    record(['prompt', p.planMode, p.initialTools[0].function.name, await p.projectMemoryPending, await p.playbooksPending]);
    return { prepared: true };
  };
  TurnParts.createTurnRequest = r => {
    record(['request', r.prompt.prepared, r.scratchpadOffered]);
    throw new Error('request reached');
  };
  endUnprepared = async (context, error) => { record(error.message); };
  recordMissionBudgetTrippedChange = (id, change) => record(['ledger', change.turnSeq, change.reserveEstimate]);
  logEvent = row => record(row.kind);
}`)(row => trace.push(row));

function begin(id, kind) {
  trace.length = 0;
  const session = { id, kind, turnSeq: 2, messages: [{ role: 'assistant', content: 'earlier' }] };
  const done = app.runOpenAiTurn({ session, message: 'again', messageMeta: { origin: 'inbox' }, driverAuto: true,
    provider: { id: 'local', model: 'm', baseUrl: 'http://unused.invalid' }, cwd: root, onEvent() {},
    config: { defaultWorkspace: root, privacyModeV1: 'off', permissionMode: id === 'sess_plan' ? 'plan' : 'default' } });
  return { session, done };
}
const first = ['save', true, 3, 2, 2], ack = ['ack', 7, 9];
test('a failed first save leaves the rollback notices pending and skips preparation', async () => {
  await assert.rejects(begin('sess_unsaved').done, /save failed/);
  assert.deepEqual(trace, [first]);
});
test('the save precedes acknowledgement and a delayed skill refusal wins over the earlier rejection', async () => {
  const { session, done } = begin('sess_skills');
  await done;
  assert.deepEqual(trace, [first, ack, 'caps', 'roles', 'memory', 'playbooks', 'skills', 'skills failed']);
  const user = session.messages[1], history = session.providerHistory;
  assert.deepEqual([user.content, user.turnSeq, user.source, user.meta], ['again', 3, 'mission-driver', { origin: 'inbox' }]);
  assert.equal(history[0].content, 'earlier');
  assert.equal(history[1].meta, user.meta);
  assert.match(history[1].content, /^again\n\n[^\n]+\n.+/);
});
test('a steward turn skips project reads and reports a role failure after checking skills', async () => {
  await begin('sess_roles', 'steward').done;
  assert.deepEqual(trace, [first, ack, 'caps', 'roles', 'skills', 'roles failed']);
});
test('the prompt and request use the same tools after the bridge and skill checks', async () => {
  const { session, done } = begin('sess_plan');
  await done;
  assert.deepEqual(trace, [first, ack, 'caps', 'roles', 'memory', 'playbooks', 'skills', 'bridge', 'native',
    ['prompt', true, 'scratchpad_write', null, []], ['request', true, true], 'request reached']);
  assert.deepEqual(session.toolSchemaRoutes[0].names, ['scratchpad_write']);
});

test('catalogue reads the replacement history and publishes schema changes after the result in operation order', () => {
  trace.length = 0;
  const session = { providerHistory: [] };
  const toolLoading = {
    open: (_, { cheap }) => ({ direct: ['file_write'], cheap }),
    load: () => ({ loaded: ['file_read'] }), current: () => [],
    search: () => ({ retrievalVersion: 'v1', matches: [{ name: 'file_read' }] }),
    shadowSearch: () => { trace.push('shadow'); throw new Error('unavailable'); },
  };
  const catalog = app.TurnParts.createTurnCatalog({ session, config: { runtimeOptimizationShadowV1: true }, toolLoading,
    statistics: { searchBegan: () => trace.push('search') }, syncSessionToolSchemaNames: () => trace.push('sync'),
    onEvent: e => trace.push(e.loaded || e.topTools) });
  const answer = name => {
    const call = catalog.control({ name }, {});
    trace.push('result');
    call.settled();
    return call.result;
  };
  assert.equal(catalog.control({ name: 'file_read' }, {}), null);
  assert.equal(answer('tool_open').cheap, true);
  session.providerHistory = [{ role: 'user', content: '字'.repeat(30000) }];
  assert.equal(answer('tool_open').cheap, false);
  answer('tool_load');
  answer('tool_search');
  assert.deepEqual(trace, ['result', 'sync', ['file_write'], 'result', 'sync', ['file_write'], 'result', ['file_read'], 'sync',
    'search', 'result', ['file_read'], 'tool_retrieval_ranked', 'shadow']);
});

test('budget warns once, counts the next request and pauses the current mission after recording the stop', () => {
  trace.length = 0;
  const session = { id: 'sess_budget', turnSeq: 3 }, config = { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 100, openaiMaxToolIterations: 3 };
  const budget = app.TurnParts.createTurnBudget({ session, config, message: 'go', usage: { snapshot: () => ({ input: 65, output: 15 }) },
    notice: () => trace.push('note'), onEvent: e => trace.push(e.state) });
  for (let i = 0; i < 3; i++) budget.markToolProgress({ name: 'file_write', rawArgs: String(i) }, { ok: true }, i);
  assert.equal(budget.allowRound(3), true);
  session.mission = { autoMode: 'until-done' };
  assert.equal(budget.allowRequest(20), true);
  assert.equal(budget.allowRequest(20), true);
  assert.equal(budget.allowRequest(21), false);
  assert.equal(session.mission.autoMode, 'supervised');
  assert.deepEqual(trace, ['extended', 'warning', 'budget_guard_warn', 'note', 'tripped', 'budget_guard_trip', ['ledger', 3, 21], 'budget_guard_paused']);
});

test('the audit counts UTF-8 bytes, skips routed calls, updates in place and evicts the oldest entry', () => {
  const session = { turnSeq: 4, actionAudit: Array.from({ length: 200 }, (_, i) => ({ toolCallId: String(i) })) };
  const rawArgs = JSON.stringify({ path: 'C:\\work\\one.txt', content: '字'.repeat(170) });
  const write = (id, ok, wire) => app.TurnParts.recordTurnAction(session, { actionArgumentModelViewV1: true }, { id, name: 'file_write', rawArgs, wire }, { ok });
  write('200', true, {});
  assert.equal(session.actionAudit[0].toolCallId, '0');
  write('8', false);
  assert.equal(session.actionAudit[8].status, 'failed');
  write('200', true);
  assert.equal(session.actionAudit.length, 200);
  assert.equal(session.actionAudit[0].toolCallId, '1');
  assert.deepEqual(session.actionAudit.at(-1), {
    actionRef: 'action-v1:4:200', toolCallId: '200', toolName: 'file_write', turnSeq: 4,
    sha256: crypto.createHash('sha256').update(rawArgs).digest('hex'), chars: Buffer.byteLength(rawArgs), status: 'completed',
    target: { kind: 'path', basename: 'one.txt', pathHash: crypto.createHash('sha1').update('one.txt').digest('hex').slice(0, 12) },
  });
});
