'use strict';
// What must not get lost in a long talk: the message the model has not read yet, the only copy of a failure, the rules of the project;
// and what must not come along: a memory of the project this folder had before.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-continuity-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { loadServerInternals } = require('../lib/server-internals');
const load = (...names) => loadServerInternals(names, { withEval: true });
const user = content => ({ role: 'user', content });
const assistant = content => ({ role: 'assistant', content });
const provider = { id: 'test', model: 'm', contextWindow: 128000 };
const compaction = (history, config = {}) => ({
  history, scope: 'main', provider, model: 'm', config: { autoCompactMaxTokens: 20000, ...config },
  window: 128000, budget: 20000, sys: '', tools: [], onEvent() {},
});
const half = 'word '.repeat(12000), RULE = 'DO NOT PUBLISH';

test('a new message that is longer than the limit for compaction reaches the model as it was written', async () => {
  const s = load('runAutoCompaction', 'runForcedOverflowCompaction', 'estimateHistoryTokens', 'CompactionPlan');
  let summaries = 0;
  s.__eval('logEvent = () => {}');
  s.__eval('(f => { providerSummaryCall = f; })')(async () => { summaries++; return { ok: true, summary: 'old work' }; });
  const batch = [user('review this'), user(half + RULE + half)];
  assert.ok(s.estimateHistoryTokens(batch) > 20000 && s.estimateHistoryTokens(batch) < 128000, 'over the limit, inside the window');
  const long = await s.runAutoCompaction(compaction([user('old'), assistant(half + half + half), ...batch]));
  assert.equal(long.level, 2, 'what came before is summarised');
  assert.deepEqual(long.reseeded.slice(-2), batch);
  // The first message of a thread: nothing stands before it, so there is nothing to summarise and nothing to pay for.
  summaries = 0;
  const first = [user(half + RULE + half)], kept = await s.runAutoCompaction(compaction(first));
  assert.deepEqual([kept.level, summaries, first[0].content.includes(RULE)], [0, 0, true]);
});

test('an earlier message that was never answered does not cost the new one its place', () => {
  const s = load('CompactionPlan', 'estimateHistoryTokens');
  const plan = history => s.CompactionPlan.create({ ...compaction(history), pendingInput: true, trigger: 'auto', overheadTokens: 0 });
  const huge = user('word '.repeat(130000)), now = user(half + RULE + half);
  assert.ok(s.estimateHistoryTokens([huge]) > 128000);
  assert.deepEqual(plan([user('old'), assistant('ok'), huge, now]).kept, [now]);
  // What does not fit into the window at all is summarised in parts, as before; so is everything once the service has said that it is too long.
  assert.deepEqual(plan([user('old'), assistant('ok'), huge]).kept, []);
  assert.deepEqual(s.CompactionPlan.create({ ...compaction([user('old'), assistant('ok'), now]), pendingInput: true, trigger: 'forced_400' }).kept, []);
});

test('without a stored copy of the talk, a failure and what was changed stay word for word', async () => {
  const s = load('runAutoCompaction', 'estimateHistoryTokens');
  s.__eval('logEvent = () => {}; providerSummaryCall = async () => ({ ok: false, error: "none" })');
  const pair = (id, content) => [
    { ...assistant(''), tool_calls: [{ id, type: 'function', function: { name: 'shell', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: id, content },
  ];
  const failure = JSON.stringify({ ok: false, output: 'x'.repeat(40000) + 'BUILD FAILED. Do not publish' });
  const reduced = '[Ruyi observation reduced] rawRef=history:1:0123456789abcdef:2:0123456789abcdef ' + 'z'.repeat(400);
  const history = [user('task'), ...pair('a', failure), ...pair('b', reduced), ...pair('c', JSON.stringify({ ok: true, text: 'y'.repeat(9000) })), ...pair('d', 'done'), ...pair('e', 'y'.repeat(38000))];
  const run = await s.runAutoCompaction({ ...compaction(history, { runtimeObservationReducerV1: true }), snapshot: async () => '' });
  assert.ok(run.before >= 20000);
  assert.equal(history[2].content, failure);
  assert.equal(history[4].content, reduced, 'the way back to an original is not cut off');
  assert.match(history[6].content, /^\[已省略:/, 'the rest makes room, as before');
});

function turns() {
  const s = load('createTurnPrompt', 'createTurnRequest', 'providerWireProtocol', 'memoryFolderRows', 'projectKeyForCwd', 'memoryProjectDir', 'estimateHistoryTokens');
  s.__eval('logEvent = () => {}; readConfirmedSupersedeEdges = async () => []; buildMemoryConflictMap = async () => new Map()');
  const session = { id: 'test', cwd: root, prefixCache: {}, turnSeq: 1, providerHistory: [user('start')] };
  const args = { session, provider: { ...provider }, model: 'm', workingDir: root, wire: s.providerWireProtocol(provider), route: { provider },
    config: { locale: 'en-US', runtimeVolatileTailLayoutV1: true }, playbooksPending: [], agentRoles: [], initialTools: [],
    enabledSkillEntries: [], caps: {}, skillSelectionKey: () => '', skillSelectionAtLoad: '', serverToolItems: [],
    toolLoading: { current: () => [], directory: () => '', savedDirectory: () => '' } };
  const turn = async (entries = []) => {
    const status = { enabled: true, checked: true, matchCount: entries.length, candidateCount: entries.length, projectMatches: entries.length };
    s.__eval('resolveMemoryPreflight = async () => (' + JSON.stringify({ entries, status }) + ')');
    const prompt = await s.createTurnPrompt(args), request = s.createTurnRequest({ ...args, prompt });
    await request.refreshNotes('turn_start');
    await prompt.refreshMemory();
    return { prompt, request, send: async () => (await request.build(false)).messages };
  };
  const memory = (dir, id, scope) => {
    const file = path.join(dir, id + '.md');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, 'x');
    const stat = fs.statSync(file);
    return { file, id, scope, description: 'quoted ' + id, memoryVersion: stat.size + ':' + stat.mtimeMs };
  };
  return { s, args, session, turn, memory };
}

test('a folder that begins with a new project does not send on what was quoted from the old one', async () => {
  for (const scope of ['project', 'global']) {
    const { s, session, turn, memory } = turns(), own = s.projectKeyForCwd(root);
    const quoted = memory(scope === 'project' ? s.memoryProjectDir(root) : path.join(root, 'global'), 'note-' + scope, scope);
    const first = await turn([quoted]);
    assert.match(JSON.stringify(await first.send()), /quoted note/);
    const next = async () => { session.turnSeq++; session.providerHistory.push(assistant('ok'), user('go on')); return JSON.stringify(await (await turn()).send()); };
    assert.match(await next(), /quoted note/, 'it stays with its message as long as the project is the same');
    s.memoryFolderRows().set(own, { use: '1234567890abcdef' });
    // While the turn still runs, too: the last look before a request.
    if (scope === 'project') assert.doesNotMatch(first.prompt.lastCheck().memoryTurnTail, /quoted note/);
    assert.equal(/quoted note/.test(await next()), scope === 'global');
  }
});

test('notes and scratchpad count before the first request, and once', async () => {
  const { s, args, session, turn } = turns();
  args.scratchpadOffered = args.config.runtimeSessionNotesInjectV1 = true;
  s.__eval(`readSessionScratchpad = async () => ['a','b','c'].map(key => ({ key, text: '字'.repeat(1500) }));
    readSessionNotes = async () => 'retained decision';
    buildSessionNotesInjectPrompt = text => '[Ruyi session notes] ' + text;
    buildObservationRecallPrompt = () => '[Ruyi recovery index] sample'`);
  for (const tail of [true, false]) {
    args.config.runtimeVolatileTailLayoutV1 = tail;
    session.providerHistory = [user('start'), assistant('word '.repeat(8700)), user('go on')];
    const { prompt, request, send } = await turn();
    const counted = () => s.estimateHistoryTokens([{ role: 'system', content: (request.budget || prompt.budget)() }, ...session.providerHistory]);
    const before = counted(), sent = s.estimateHistoryTokens(await send());
    assert.ok(Math.abs(before - sent) < 60, `counted ${before}, sent ${sent}`);
    assert.ok(Math.abs(counted() - before) < 60, 'the history knows them now: not a second time');
  }
});

test('a budget without anything beside the message is the text of the prompt, unchanged', async () => {
  const { turn } = turns(), { prompt, request } = await turn();
  assert.equal(request.budget(), prompt.budget());
});
