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

const summary = '【目标】检查\n【已确认的决定】无\n【未完成事项】无\n【当前执行状态】已完成:无 正在进行:检查 阻塞:无 下一步:检查\n【关键文件与上下文】无';
for (const prefix of [false, true]) test(`a successful summary cannot replace unsaved evidence (prefix reuse ${prefix})`, async () => {
  const s = load('runAutoCompaction', 'summaryRequestBuilders', 'validateStructuredSummary');
  assert.ok(s.validateStructuredSummary(summary));
  const calls = [], owner = {};
  s.__eval('logEvent = () => {}');
  s.__eval('(f => { prefixSummaryCall = () => f("prefix"); providerSummaryCall = () => f("separate"); })')(kind => {
    calls.push(kind);
    return { ok: true, summary };
  });
  s.summaryRequestBuilders.set(owner, () => {});
  const step = (id, content) => [
    { ...assistant(''), tool_calls: [{ id, type: 'function', function: { name: id, arguments: '{}' } }] },
    { role: 'tool', tool_call_id: id, content },
  ];
  const edit = '{"ok":true,"receipt":"edit-521"}', warning = JSON.stringify({ ok: false, output: 'DO NOT RETRY ' + half });
  const history = [user('task'), ...step('file_edit', edit), ...step('shell', warning), ...step('scan', 'ok'), assistant('done'), user('continue ' + half)];
  const ctx = { ...compaction(history, { runtimeObservationReducerV1: true, runtimeCompactPrefixReuseV1: prefix }), privacyHistoryOwner: owner, snapshot: async () => '' };
  const run = await s.runAutoCompaction(ctx);
  assert.ok(run.before > ctx.budget && run.before < ctx.window * 0.95);
  const sent = (run.reseeded || history).map(m => m.content);
  assert.deepEqual([calls, sent.includes(edit), sent.includes(warning)], [[], true, true]);
  await s.runAutoCompaction({ ...ctx, window: 24000, provider: { ...provider, contextWindow: 24000 } });
  assert.equal(calls.length, 1, 'a full window still needs compaction');
});

for (const steward of [false, true]) test(`pending input must fit the calibrated request with its fixed prompt (steward ${steward})`, async () => {
  const s = load('runAutoCompaction', 'calibratedEstimate', 'estimateHistoryTokens', 'budgetGuardDecision');
  s.__eval('logEvent = () => {}; estimateFactor = () => ' + (steward ? 1 : 1.25));
  s.__eval('(summary => { providerSummaryCall = async () => ({ ok: true, summary }); })')(summary);
  const window = 32768, history = [user('word '.repeat(22000))], sys = steward ? 'word '.repeat(6000) : '';
  const ctx = { ...compaction(history), window, sys, provider: { ...provider, contextWindow: window },
    ...(steward ? { promptOverride: 'summarize', planOpts: { budgetOverride: 20000 } } : {}) };
  const size = rows => s.calibratedEstimate(ctx.provider, 'm', [{ role: 'system', content: sys }, ...rows], []);
  assert.ok(s.estimateHistoryTokens(history) < window * 0.95 && size(history) > window, String(size(history)));
  const run = await s.runAutoCompaction(ctx);
  assert.equal(run.level, 2);
  assert.equal(s.budgetGuardDecision(0, size(run.reseeded), window, 0.8), 'ok');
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
    s.__eval('resolveMemoryPreflight = async (session, cwd) => { const found = ' + JSON.stringify({ entries, status }) + '; return { ...found, library: Object.assign(memoryLibraryFor(found.entries, cwd), memoryAskedNow(session)) }; }');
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

test('an empty memory index cannot recommend a list tool on a request without tools', async () => {
  const { s, args, turn, memory } = turns();
  args.config.memoryIndexCharCapV1 = 500;
  const entry = { ...memory(s.memoryProjectDir(root), 'lint', 'project'), name: 'n'.repeat(120), description: 'd'.repeat(160) };
  const { request } = await turn([entry]);
  const body = await request.build(false);
  assert.equal(body.tools, undefined);
  const index = body.messages.at(-1).content.split('<workbench-memory-check').at(-1);
  assert.match(index, /None of the relevant entries/);
  assert.doesNotMatch(index, /workbench_memory_list/);
});

test('a read-only Claude workflow cannot recommend a memory tool from the main session', async () => {
  const s = load('runAgentWorkflow', 'claudeSubagentPermission', 'ThreadMemoryHooks');
  const config = { locale: 'en-US', memoryIndexCharCapV1: 500, includeWorkbenchMcp: true, permissionMode: 'default', defaultWorkspace: root };
  const entry = { id: 'lint', scope: 'project', file: path.join(root, 'lint.md'), name: 'n'.repeat(120), description: 'd'.repeat(160) };
  let sent;
  s.__eval(`logEvent = appendAgentRunEvent = () => {}; saveAgentRun = async () => {};
    agentRunEventsJournal = () => ({ preflight: async () => {} }); getAgentRoleLibrary = async () => [];
    buildMemoryConflictMap = async () => new Map()`);
  s.__eval('(entry => { resolveMemoryPreflight = async () => ({ entries: [entry], status: { checked: true, matchCount: 1, projectMatches: 1, candidateCount: 1 } }); })')(entry);
  s.__eval('(f => { runSubAgent = f; })')(async args => { sent = args; return { ok: true, result: 'done' }; });
  const result = await s.runAgentWorkflow({ parentSession: { id: 'test', cwd: root, memoriesExplicit: false }, config, onEvent() {}, maxNodes: 1,
    nodes: [{ id: 'review', task: 'lint', engine: 'claude', toolTier: 'read', isolation: 'none' }] });
  assert.equal(result.ok, true, result.error);
  assert.equal(sent.config.includeWorkbenchMcp, true);
  assert.equal(s.claudeSubagentPermission(sent.permModeOverride, sent.toolTier).capped, true);
  // The step gets its memories when it starts, not when it is planned (13k2).
  const said = (await s.ThreadMemoryHooks.forHelper({ parentSession: sent.parentSession, config: sent.config, cliType: 'claude', ...sent.stepMemory })).into(sent.task);
  assert.match(said, /None of the relevant entries/);
  assert.doesNotMatch(said, /workbench_memory_list/);
});

test('the project can change after refresh and before encoding a request', async () => {
  for (const cap of [500, 1000, 16000]) {
    const { s, args, session, turn, memory } = turns();
    args.config.memoryIndexCharCapV1 = cap;
    const send = async entries => {
      const rows = await (await turn(entries)).send();
      session.turnSeq++;
      session.providerHistory.push(assistant('ok'), user('go on'));
      return JSON.stringify(rows);
    };
    assert.match(await send([memory(path.join(root, 'global'), 'common', 'global')]), /quoted common/);
    assert.match(await send([memory(s.memoryProjectDir(root), 'local', 'project')]), /quoted local/);
    const pending = await turn();
    s.memoryFolderRows().set(s.projectKeyForCwd(root), { use: '1234567890abcdef' });
    const body = JSON.stringify(await pending.send());
    assert.deepEqual([body.includes('quoted common'), body.includes('quoted local')], [true, false], String(cap));
  }
});

for (const tail of [true, false]) test(`the first budget counts converted references and their index (volatile tail ${tail})`, async () => {
  const { s, args, session, turn } = turns();
  args.config.runtimeVolatileTailLayoutV1 = tail;
  args.config.runtimeObservationRecallV1 = args.config.runtimeObservationReducerV1 = true;
  let seals = 0;
  s.__eval('(f => { observationSealRawRef = f; })')(() => 'history:v2:' + 'a'.repeat(32) + '.abc.' + 'x'.repeat(92) + '.' + ++seals);
  session.providerHistory = [user('task'), ...Array.from({ length: 8 }, (_, i) => ({
    role: 'tool', tool_call_id: 'r' + i, content: '[Ruyi observation reduced] rawRef=history:1:0123456789abcdef:' + i + ':0123456789abcdef',
  })), user('continue')];
  const { request, send } = await turn();
  const budget = request.budget(), rows = request.budgetRows?.() || session.providerHistory;
  const before = s.estimateHistoryTokens([{ role: 'system', content: budget }, ...rows]);
  const messages = await send();
  const sent = s.estimateHistoryTokens(messages);
  assert.equal(seals, 8);
  assert.match(session.providerHistory[1].content, /history:1:/);
  assert.equal((JSON.stringify(messages).match(/history:v2:/g) || []).length, 16);
  assert.ok(Math.abs(before - sent) < 60, `counted ${before}, sent ${sent}`);
  const checked = await s.__eval('runAutoCompaction')({ ...compaction(session.providerHistory), sys: budget, budgetRows: request.budgetRows });
  assert.equal(checked.before, before);
  session.providerHistory = [user('new task')];
  await request.refreshNotes('compaction');
  assert.doesNotMatch(request.budget(), /history:v2:/);
  assert.deepEqual(request.budgetRows(), session.providerHistory);
});

test('shortening converted tool results in place makes room without a summary', async () => {
  const { s, args, session, turn } = turns();
  args.config.runtimeObservationReducerV1 = false;
  let summaries = 0, after;
  s.__eval("observationSealRawRef = () => 'history:v2:' + 'x'.repeat(140)");
  s.__eval('(f => { providerSummaryCall = f; })')(async () => { summaries++; return { ok: true, summary }; });
  const history = session.providerHistory = [user('task'), assistant(RULE), user('check')];
  for (let i = 0; i < 22; i++) {
    const id = 'r' + i;
    history.push({ ...assistant(''), tool_calls: [{ id, type: 'function', function: { name: 'shell', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: id, content: '[Ruyi observation reduced] rawRef=history:1:0123456789abcdef:' + i + ':0123456789abcdef ' + 'word '.repeat(1000) });
  }
  history.push(assistant('done'), user('continue'));
  const first = history[4], { request, send } = await turn(), sys = request.budget();
  assert.match(request.budgetRows()[4].content, /history:v2:/);
  const ctx = { ...compaction(history, args.config), sys, budgetRows: request.budgetRows, onLevel1: info => { after = info.after; } };
  const run = await s.__eval('runAutoCompaction')(ctx);
  assert.ok(run.before > ctx.budget);
  assert.equal(history[4], first);
  assert.match(first.content, /^\[已省略:/);
  assert.equal(summaries, 0);
  assert.equal(run.level, 1);
  assert.ok((run.reseeded || history).some(row => row.content === RULE));
  const counted = request.budgetRows();
  assert.equal(counted[4].content, first.content);
  assert.match(counted.at(-3).content, /history:v2:/);
  const sent = s.estimateHistoryTokens(await send());
  assert.ok(sent < ctx.budget && Math.abs(after - sent) < 60, `counted ${after}, sent ${sent}`);
});

for (const factor of [1, 0.9]) test(`a scratchpad cannot displace pending input in a fitting request (factor ${factor})`, async () => {
  const { s, args, session, turn } = turns();
  const window = args.provider.contextWindow = 32768, budget = window * 0.85;
  args.scratchpadOffered = true;
  s.__eval("readSessionScratchpad = async () => ['a', 'b'].map(key => ({ key, text: '字'.repeat(1500) }))");
  let calls = 0;
  s.__eval('(f => { providerSummaryCall = f; estimateFactor = () => ' + factor + '; })')(async () => { calls++; return { ok: true, summary }; });
  const part = '文'.repeat(factor === 1 ? 18750 : 22500);
  const batch = [user(part + '请勿发布' + part)];
  if (factor === 1) batch.push(user('继续'));
  const history = session.providerHistory = [user('old'), assistant('ok'), ...batch];
  const { request } = await turn();
  const ctx = { ...compaction(history), provider: args.provider, config: args.config, window, budget,
    sys: request.budget(), budgetRows: request.budgetRows };
  const run = s.__eval('runAutoCompaction'), result = await run(ctx);
  assert.ok(result.before > budget && result.before < window * 0.95, String(result.before));
  assert.ok((result.reseeded || history).some(row => row.content.includes('请勿发布')), 'the middle of the document survives');
  assert.equal(calls, 0);
  assert.deepEqual((result.reseeded || history).slice(-batch.length), batch);
  const overflow = await run({ ...ctx, history: [user('old'), assistant('ok'), user(part.repeat(3))] });
  assert.ok(overflow.before > window && overflow.level === 2 && calls === 1);
});

for (const scratch of [true, false]) test(`a converted reference counts once after a tool call (${scratch ? 'scratchpad' : 'session notes'})`, async () => {
  const { s, args, session, turn } = turns();
  args.scratchpadOffered = scratch;
  args.config.runtimeSessionNotesInjectV1 = !scratch;
  session.providerHistory = [user('文'.repeat(1900))];
  s.__eval(`observationSealRawRef = () => 'history:v2:' + 'x'.repeat(140);
    readSessionScratchpad = async () => [{ key: 'a', text: '字'.repeat(1400) + ' history:1:0123456789abcdef:2:0123456789abcdef' }];
    readSessionNotes = async () => renderSessionNotesMarkdown({ decisions: (await readSessionScratchpad())[0].text })`);
  const { request, send } = await turn();
  const first = request.budget();
  await send();
  session.providerHistory.push({ ...assistant(''), tool_calls: [{ id: 'a', type: 'function', function: { name: 'shell', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', content: 'done' });
  const second = request.budget(), messages = await send();
  const counted = s.estimateHistoryTokens([{ role: 'system', content: second }, ...request.budgetRows()]);
  const sent = s.estimateHistoryTokens(messages), decide = n => s.__eval('budgetGuardDecision')(4000, n, 8000, 0.8);
  assert.equal(decide(sent), 'ok');
  assert.equal(decide(counted), 'ok', `counted ${counted}, sent ${sent}`);
  assert.ok(Math.abs(counted - sent) < 60, `counted ${counted}, sent ${sent}`);
  for (const text of [first, second, JSON.stringify(messages)]) {
    assert.equal((text.match(/history:v2:/g) || []).length, 1);
    assert.doesNotMatch(text, /history:1:/);
  }
  if (!scratch) {
    session.providerHistory = [user('【压缩摘要】\n' + summary), assistant('ok'), user('continue')];
    await request.refreshNotes('compaction');
    assert.doesNotMatch(request.budget() + JSON.stringify(await send()), /Ruyi session notes/);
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
