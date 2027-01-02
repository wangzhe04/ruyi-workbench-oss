'use strict';
// No server or model needed. Hold the real turn at the slot and the real memory writer behind a previous write.
require('../lib/self-isolate-home');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rights-'))), work = path.join(root, 'work');
fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const s = require('../lib/server-internals').loadServerInternals([
  'paths', 'flushWorkbenchLogs', 'readConfig', 'writeConfig', 'saveMemory', 'createSession', 'loadSession', 'updateSessionMeta',
  'activeChildren', 'StewardHooks', 'toolCall', 'SessionExecutionHooks', 'stewardLaunchingTurns', 'sessionMetaDeferChains', 'sessionWriteChains',
  'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'steerSessionCore', 'drainSteerQueue', 'unheardWords', 'handOverWords',
  'syncProviderHistoryFromDisplay', 'buildClaudeRecoveryHistory', 'compactHistoryFromSession', 'summaryTranscript',
  'summaryTaskSourceHistory', 'chunkHistoryByBudget', 'maybeGiven', 'prefixSummaryCall', 'summaryRequestBuilders', 'compactionTaskText',
], { withEval: true });
const starts = [], real = { ...s.StewardHooks };
let base, id, seq = 0;
const level = stewardRightsV1 => s.writeConfig({ ...base, stewardRightsV1 });
const call = (name, args, trigger = 'user') => s.toolCall(name, { sessionId: id, ...args },
  { trigger, session: { id: 'steward', kind: 'steward', messages: [], providerHistory: [], turnSeq: ++seq } });
const relay = (trigger = 'inbox') => call('steward_thread_continue', { message: 'quarterly', memories: [{ id: 'units' }] }, trigger);
before(async () => {
  fs.mkdirSync(s.paths.logs, { recursive: true });
  base = { ...await s.readConfig(), stewardEnabledV1: true, permissionMode: 'auto', defaultWorkspace: work, recentWorkspaces: [],
    stewardThreadBriefV1: false, autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    stewardAutoActions: { relay: true }, activeProvider: 'fake', providers: [{ id: 'fake', type: 'openai-compat', label: 'Fake', model: 'fake', baseUrl: 'https://example.invalid', apiKey: 'k' }] };
  await level('free');
  assert.ok((await s.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description: '季报的数字用千为单位', body: 'x' }, work)).ok);
  s.__eval('runOpenAiTurn = runClaudeTurn = async ({ message }) => StewardHooks.testDispatch(message)');
});
beforeEach(async () => {
  starts.length = 0;
  Object.assign(s.StewardHooks, real, { testDispatch: message => starts.push(message), userAskedFor: async () => ({ asked: true, answered: true }) });
  await level('free');
  id = (await s.createSession({ title: '季报', cwd: work })).id;
});
after(async () => {
  await s.flushWorkbenchLogs({ allowFailure: true });
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
async function settled() {
  for (let n = 0; n < 500 && s.stewardLaunchingTurns.has(id); n++) await new Promise(done => setTimeout(done, 10));
  assert.equal(s.stewardLaunchingTurns.has(id), false);
  await s.sessionMetaDeferChains.get(id);
  return s.loadSession(id);
}
for (const takeBack of [true, false]) test('admission after waiting honours ' + (takeBack ? 'taking the thread back' : 'Stop'), async () => {
  const before = await s.loadSession(id);
  let waited = false;
  s.StewardHooks.acquireTurnSlot = async () => {
    waited = true;
    if (takeBack) await s.updateSessionMeta(id, { stewardWatch: false });
    else assert.ok(s.requestSessionExecutionStop(id, s.sessionExecutionSnapshot(id), 'stopped', 'you').stopped);
    return { granted: takeBack };
  };
  const result = await relay(), now = await settled();
  assert.ok(waited, JSON.stringify(result));
  assert.deepEqual([result.ok, result.reason, starts, result.memories.given, now.memoryPins || [], now.messages, now.launchedBy, now.stewardLastTurn],
    [false, takeBack ? 'not_handed_over' : 'target_stopped', [], [], [], before.messages, before.launchedBy, before.stewardLastTurn]);
  assert.ok(!(await s.__eval('stewardReadInboxRows')()).some(row => row.sessionId === id));
  if (!takeBack) {
    s.StewardHooks.acquireTurnSlot = real.acquireTurnSlot;
    const again = await relay();
    assert.deepEqual([again.ok, again.reason, starts], [false, 'target_stopped', []]);
  }
});
test('a stop recorded at the same turn number after the driver loads the thread survives admission', async () => {
  const admit = s.SessionExecutionHooks.admitModel;
  const stop = { seq: 0, ok: false, aborted: true, at: new Date().toISOString() };
  s.SessionExecutionHooks.admitModel = async args => {
    await admit?.(args);
    await s.updateSessionMeta(id, { stewardLastTurn: stop }, { waitForCommit: true });
  };
  try {
    const result = await relay(), now = await settled();
    assert.deepEqual([result.ok, result.reason, starts, now.memoryPins || [], now.launchedBy, now.stewardLastTurn?.at],
      [false, 'target_stopped', [], [], undefined, stop.at]);
  } finally { s.SessionExecutionHooks.admitModel = admit; }
});
// A place can come free after an hour. He has other things to do meanwhile.
for (const meanwhile of ['nothing', 'taken back', 'stopped', 'a lower level']) test('a thread that waits long for its place does not hold up the steward; meanwhile: ' + meanwhile, async () => {
  const place = Promise.withResolvers(), before = await s.loadSession(id);
  s.StewardHooks.acquireTurnSlot = () => place.promise;
  let result;
  try {
    result = await Promise.race([relay(), new Promise(done => setTimeout(done, 8000, null))]);
    assert.ok(result, 'he still waits for the place'); assert.equal(result.ok, true); assert.deepEqual(starts, []);
    assert.deepEqual(result.memories.given.map(row => row.id), ['units']);
    if (meanwhile === 'taken back') await s.updateSessionMeta(id, { stewardWatch: false });
    if (meanwhile === 'a lower level') await level('careful');
    if (meanwhile === 'stopped') assert.ok(s.requestSessionExecutionStop(id, s.sessionExecutionSnapshot(id), 'stopped', 'you').stopped);
  } finally { place.resolve({ granted: meanwhile !== 'stopped', release() {} }); }
  const now = await settled();
  for (let n = 0; n < 200 && meanwhile !== 'nothing' && (await s.loadSession(id)).memoryPins?.length; n++) await new Promise(done => setTimeout(done, 10));
  const rows = (await s.__eval('stewardReadInboxRows')()).filter(row => row.sessionId === id);
  assert.equal(rows.length, meanwhile === 'nothing' ? 0 : 1);
  if (rows.length) {
    const [row] = rows, rt = s.__eval('stewardRunnerRuntime');
    assert.equal(row.kind, 'done'); assert.equal(row.payload.aborted, true);
    assert.match(row.payload.summary, /未启动|did not start/i);
    assert.doesNotMatch(JSON.stringify(row), /quarterly/);
    assert.equal(s.__eval('stewardSelfServePlan')(row), null);
    const held = s.__eval('stewardRuntime').refusedStarts;
    assert.ok(held.has(row.inboxSeq));
    const stopped = rt.stopped; rt.stopped = false;
    try {
      held.clear();
      s.__eval('stewardOnInboxBatch')([row, row]); // restart and a second look before the next ordinary turn
      assert.deepEqual(rt.queue, []); assert.equal(held.size, 1);
    } finally { rt.stopped = stopped; }
    const prompt = async () => (await s.__eval('buildStewardSystemPrompt')({ id: 'steward', messages: [] }, await s.readConfig(), {})).volatile;
    try {
      rt.inflight = { kind: 'user' };
      assert.equal((await prompt()).split(row.payload.summary).length, 2);
      await s.__eval('stewardNoteHandled')([row]);
      rt.inflight = { kind: 'user' };
      assert.ok(!(await prompt()).includes(row.payload.summary));
    } finally { rt.inflight = null; }
  }
  if (meanwhile === 'nothing') { assert.deepEqual(starts, ['quarterly']); assert.equal((await s.loadSession(id)).memoryPins.length, 1); return; }
  assert.deepEqual([starts, (await s.loadSession(id)).memoryPins || [], now.messages, now.launchedBy, now.stewardLastTurn], [[], [], before.messages, before.launchedBy, before.stewardLastTurn]);
});

const his = { role: 'user', content: 'quarterly', meta: { origin: 'steward' } };
const person = { role: 'user', content: 'annual', steered: true };
test('external compact leaves unread words for delivery, including after a failed put-in', async () => {
  const session = await s.loadSession(id);
  session.turnSeq = 1;
  session.messages = [{ role: 'user', content: 'already heard' }, { role: 'assistant', content: 'answer' },
    { ...person, turnSeq: 1, unheard: true, attachments: [{ name: 'figures.csv' }] },
    { ...his, turnSeq: 1, steered: true, unheard: 'maybe' }];
  await s.__eval('saveSession')(session);
  s.__eval('globalThis.__summary = providerSummaryCall; providerSummaryCall = async (_, rows) => ({ ok: true, summary: JSON.stringify(rows) })');
  try {
    const result = await s.__eval('runAgentExternalCompact')(id, { ...await s.readConfig(), compactProviderId: 'fake' });
    assert.ok(result.ok, JSON.stringify(result));
  } finally { s.__eval('providerSummaryCall = globalThis.__summary'); }
  const saved = await s.loadSession(id);
  assert.match(saved.agentRecoverySummary, /already heard/);
  assert.doesNotMatch(saved.agentRecoverySummary, /annual|quarterly|figures.csv/);
  const first = s.unheardWords(saved, false);
  assert.deepEqual(first.rows.map(row => row.unheard), [true, 'maybe']);
  assert.equal(s.unheardWords(saved, true).text, '');
  const tell = s.__eval('tellWords');
  await tell(saved, first); await tell(saved, first, false);
  const retry = await s.loadSession(id), next = s.unheardWords(retry, false);
  assert.deepEqual(next.rows.map(row => row.unheard), [true, 'maybe']);
  for (const word of ['annual', 'quarterly']) assert.equal(next.text.split(word).length, 2);
  assert.match(next.text, /可能/);
  s.__eval('wordsWereRead')(next.rows, 2);
  assert.match(JSON.stringify(s.compactHistoryFromSession(retry)), /annual/);
  assert.equal(s.unheardWords(retry, false).text, '');
});

test('privacy projection also excludes an interruption before dropping its unread flag', async () => {
  const session = await s.loadSession(id);
  session.messages = [person, { ...person, content: 'unread', unheard: true }];
  await s.__eval('saveSession')(session);
  const config = { ...await s.readConfig(), privacyModeV1: 'basic', compactProviderId: 'fake' };
  const gateway = s.__eval('PrivacyGateway'), hooks = s.__eval('PrivacyCore.configHooks');
  const { sealLocal, openLocal } = hooks, fixture = require('../lib/privacy-test-fixture').fixture();
  const setup = s.__eval(`(() => {
    const read = readConfig, call = providerSummaryCall;
    return { use: config => { readConfig = async () => config; providerSummaryCall = async (_, rows) => ({ ok: false, error: rows }); },
      restore: () => { readConfig = read; providerSummaryCall = call; } };
  })()`);
  try {
    hooks.sealLocal = (...args) => fixture.vault.sealLocal(...args);
    hooks.openLocal = (...args) => fixture.vault.openLocal(...args);
    setup.use(config); gateway.configure(config);
    const { error: sent } = await s.__eval('runAgentExternalCompact')(id);
    assert.deepEqual(sent.map(row => row.content), ['annual']);
  } finally {
    setup.restore(); Object.assign(hooks, { sealLocal, openLocal }); gateway.configure(await s.readConfig());
  }
  assert.equal(s.unheardWords(await s.loadSession(id), false).rows[0].content, 'unread');
});

test('cached summary identifies the steward in the final instruction and in the original task, preserving every old row', async () => {
  const session = await s.loadSession(id), rows = [person, his, person, his], before = structuredClone(rows);
  let sent;
  s.summaryRequestBuilders.set(session, request => { sent = request; return null; });
  await s.prefixSummaryCall(session, {}, rows, { upto: 3, config: { locale: 'en-US', runtimeSummaryPromptI18nV1: true } });
  assert.deepEqual(rows, before);
  assert.match(sent.instruction, /steward.*2|2.*steward/i);
  assert.match(s.compactionTaskText(his), /管家|steward/i);
  const old = { ...his, content: '[用户插话] old' };
  assert.doesNotMatch(s.summaryTranscript([old])[0].content, /用户插话/);
  assert.equal(old.content, '[用户插话] old');
});
for (const cli of [true, false]) test((cli ? 'Claude Code' : 'provider') + ' summaries identify speakers in the transcript, fragments and evidence', () => {
  const messages = [his, { ...his, meta: { origin: 'inbox' } }, { role: 'user', content: 'auto', source: 'mission-driver' }, person,
    { role: 'user', content: 'owner', meta: { origin: 'external-owner' } }];
  const copy = structuredClone(messages), history = cli ? s.compactHistoryFromSession({ messages }) : messages;
  if (cli) assert.match(history[0].content, /管家|steward/i);
  const rows = s.summaryTranscript(history);
  assert.equal(rows[0].content.match(/管家/g)?.length, 1);
  assert.deepEqual(rows.map(row => /管家|steward/i.test(row.content)), [true, true, true, false, false]);
  assert.deepEqual([...s.summaryTaskSourceHistory(rows).sources.values()].map(row => row.role), ['steward', 'steward', 'steward', 'user', 'user']);
  const chunks = s.chunkHistoryByBudget([{ ...rows[0], content: rows[0].content.repeat(200) }], 120);
  assert.match(chunks[0][0].content, /【管家】/);
  assert.deepEqual(messages, copy);
});
test('provider labels only the new interruption, including when its attachments cannot be read', async () => {
  const session = { id, messages: [], providerHistory: [{ ...his, content: '[用户插话] old' }] }, before = structuredClone(session.providerHistory);
  const reg = { state: 'running', kind: 'openai', session, steerQueue: [] };
  s.activeChildren.set(id, reg);
  try {
    for (const bySteward of [true, false]) assert.ok((await s.steerSessionCore({ sessionId: id, text: 'one', bySteward })).body.ok);
    await s.drainSteerQueue(reg, session, () => {}, false);
    assert.deepEqual(session.providerHistory.map(row => row.content), [before[0].content, '[管家插话] one', '[用户插话] one']);
    reg.recordings = { attachments() { throw new Error('gone'); } };
    reg.steerQueue.push({ text: 'two', meta: his.meta, attachments: [{ id: 'gone' }] });
    await s.drainSteerQueue(reg, await s.loadSession(id), () => {});
    assert.match((await s.loadSession(id)).providerHistory.at(-1).content, /^\[管家插话\] two/);
  } finally { s.activeChildren.delete(id); }
});
test('Claude Code gets the steward label on stdin and on uncertain replay', async () => {
  const session = await s.loadSession(id), sent = [];
  s.activeChildren.set(id, { kind: 'claude', interactive: true, state: 'running', session, buildSteerAttachmentPrompt: () => '',
    child: { stdin: { writable: true, destroyed: false, write: line => sent.push(JSON.parse(line)) } } });
  try { assert.ok((await s.steerSessionCore({ sessionId: id, text: 'one', bySteward: true })).body.ok); }
  finally { s.activeChildren.delete(id); }
  const text = sent[0].message.content[0].text;
  assert.equal(text, '[管家插话] one');
  assert.match(s.maybeGiven(text), /^\[管家插话,可能/);
});
for (const unheard of [true, 'maybe', undefined]) test('handover and recovery keep the speaker, unread state ' + unheard, () => {
  const row = { ...his, steered: true, turnSeq: 1, unheard }, to = { messages: [] };
  s.handOverWords({ turnSeq: 1, messages: [row] }, to);
  if (unheard) assert.match(s.unheardWords(to, false).text, /^\[管家插话,/);
  if (unheard) assert.match(s.unheardWords(to, false, { message: row.content }).text, /^\[管家插话,/, 'equal words from the person have a different speaker');
  // What was not heard stands in front of the message, so the copy of the conversation does not say it a second time.
  if (unheard) assert.equal(s.buildClaudeRecoveryHistory(to.messages), ''); else assert.match(s.buildClaudeRecoveryHistory(to.messages), /<steward>\nquarterly/);
  s.syncProviderHistoryFromDisplay(to);
  assert.match(to.providerHistory[0].content, unheard === 'maybe' ? /^\[管家插话,可能/ : /^\[管家插话\]/);
});

for (const along of [true, false]) test('level falls to careful while the ' + (along ? 'accompanying' : 'direct') + ' memory write is queued', async () => {
  const blocked = Promise.withResolvers(), queued = Promise.withResolvers();
  const previous = s.sessionWriteChains.set;
  s.sessionWriteChains.set(id, blocked.promise);
  s.sessionWriteChains.set = function (key, write) { if (key === id) queued.resolve(); return previous.call(this, key, write); };
  const result = along ? relay('user') : call('steward_thread_memory_set', { give: [{ id: 'units' }] });
  try {
    await Promise.race([queued.promise, result.then(value => assert.fail(JSON.stringify(value)))]);
    await level('careful');
  } finally { delete s.sessionWriteChains.set; blocked.resolve(); }
  const got = await result, now = await settled();
  assert.deepEqual(now.memoryPins || [], []);
  if (along) assert.deepEqual([starts, got.ok, got.memories.given, got.memories.skipped[0].reason], [['quarterly'], true, [], 'ask_first']);
  else assert.deepEqual([got.ok, got.error, got.reason], [false, 'propose_required', 'changed_meanwhile']);
});
