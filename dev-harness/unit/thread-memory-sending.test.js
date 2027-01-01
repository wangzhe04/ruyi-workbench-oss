'use strict';
// 4.0: a memory that the person takes away from a thread is in nothing that is sent afterwards (13k2): not in the next request of a turn that is under way, not in
// what a memory tool gave back before, not in the text for a summary, not in what a helper or a step of a workflow gets after a wait, not in a message for
// Claude Code that was being prepared. Real functions, a data folder of its own; a service and a program in this process that stop where the test wants them to.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sending-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const FAKE = path.join(__dirname, '..', '..', 'ruyi-workbench', 'tools', 'fake-claude.js'), SAID = path.join(root, 'stdin.txt'), ARGS = path.join(root, 'argv.json');
Object.assign(process.env, { WCW_FAKE_CLAUDE: FAKE, WCW_FAKE_STDIN_CAPTURE: SAID, WCW_FAKE_ARGV_CAPTURE: ARGS, WCW_FAKE_SID: 'fake-claude-sending-0001' });
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'readConfig', 'mutateConfig', 'createSession', 'loadSession', 'mutateSession', 'runSessionTurn', 'runSubAgent', 'runAgentWorkflow',
  'acquireResourceLease', 'releaseResourceLease', 'normalizeAgentResource', 'saveMemory', 'loadMemoryRegistry', 'storeThreadMemories', 'threadMemoryLibrary', 'projectKeyForCwd', 'ThreadMemoryHooks', 'AgentLoopHooks', 'providerSummaryCall', 'prefixSummaryCall',
  'summaryRequestBuilders', 'writeHistorySnapshot', 'rehydrateObservation', 'searchObservationSnapshots', 'buildCompactionToolIndex', 'stewardToolCallText', 'memoryToolOf', 'threadMemoryWithdrawn'], { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true }); app.__eval('networkAnchors = () => [];');
let fake, step = () => 'ok';
runner.before(async () => {
  fake = await startFakeProvider({ handler: request => step(request) });
  await app.mutateConfig(config => Object.assign(config, { providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake', defaultWorkspace: root, permissionMode: 'bypass', privacyModeV1: 'off', autoImportClaudeCodeMcp: false, toolLoadingMode: 'full',
    includeWorkbenchMcp: false, stewardThreadBriefV1: false, useClaudeCode: true, autoResumeClaudeSessions: true, engineMode: 'interactive', summaryEntityCheckV1: false, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false } }));
});
runner.after(async () => { await fake.close(); await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 90000 }, body);

let round = 0; const MARK = 'only-on-tuesdays-', folder = () => { const made = path.join(root, 'p' + (++round)); fs.mkdirSync(made); return made; };
const note = async (cwd, id, more = {}) => { const done = await app.saveMemory({ id, scope: 'project', type: 'lesson', name: 'Name ' + id, description: 'says ' + MARK + id, body: 'Body ' + MARK + id, ...more }, cwd); assert.equal(done.ok, true, JSON.stringify(done)); return (await app.loadMemoryRegistry(cwd)).find(row => row.id === id); };
const change = async (id, cwd, act, entry) => { const done = await app.storeThreadMemories(id, [{ act, entry: entry && { id: entry.id, scope: entry.scope, born: entry.createdAt }, by: 'person' }], cwd, await app.loadMemoryRegistry(cwd)); assert.equal(done.ok, true, JSON.stringify(done)); };
const all = body => JSON.stringify(body.messages), rowsOf = (body, role) => body.messages.filter(row => row.role === role), textOf = row => (typeof row.content === 'string' ? row.content : (row.content || []).map(part => part.text || '').join('\n'));
const paired = body => body.messages.forEach((row, i) => { for (const call of row.tool_calls || []) assert.ok(body.messages.slice(i + 1).some(answer => answer.role === 'tool' && answer.tool_call_id === call.id), 'an answer for ' + call.id); });
// The calls of a scripted model: one after the other, and before each answer what happens then.
const script = (...steps) => { const asked = []; step = async request => { const at = asked.push(structuredClone(request.body)) - 1; return (await steps[Math.min(at, steps.length - 1)](request)) || textFrames('done'); }; return asked; };
const readCall = (id, callId = 'c-' + id) => toolCallFrames('workbench_memory_read', { id, scope: 'project' }, callId);

const HERE = 'a'.repeat(16), library = (...notes) => app.threadMemoryLibrary(Object.assign(notes.map(row => ({ scope: 'project', ...row })), { sealed: [] }), HERE);
const asks = (id, name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }), answers = (id, value) => ({ role: 'tool', tool_call_id: id, content: typeof value === 'string' ? value : JSON.stringify(value) });
const sent = (session, rows, lib = library()) => app.ThreadMemoryHooks.sendable({ id: 's', messages: [], ...session }, lib, rows);

test('a receipt stands where a memory tool gave back what the thread may no longer have; rows, order and pairs stay', () => {
  const memory = (id, more = {}) => ({ id, scope: 'project', name: 'N ' + id, description: 'D ' + id, body: 'B ' + id, createdAt: '2026-01-01T00:00:00.000Z', ...more }), away = { memoryExclusions: [{ id: 'gone', scope: 'project', born: '2026-01-01T00:00:00.000Z' }] };
  const rows = [{ role: 'user', content: 'look' }, asks('1', 'workbench_memory_read', { id: 'gone' }), answers('1', { ok: true, memory: memory('gone') }), asks('2', 'workbench_memory_read', { id: 'stays' }), answers('2', { ok: true, memory: memory('stays') }),
    asks('3', 'workbench_memory_list', {}), answers('3', { ok: true, count: 2, memories: [memory('gone'), memory('stays')] }), asks('4', 'file_read', { path: 'a' }), answers('4', { ok: true, id: 'gone', scope: 'project', content: 'a file' }),
    asks('5', 'tool_invoke_read', { name: 'workbench_memory_read', arguments: { id: 'gone' } }), answers('5', { ok: true, memory: memory('gone') }), asks('6', 'tool_call', { name: 'workbench_memory_read', arguments: { id: 'gone' } }), answers('6', { ok: true, memory: memory('gone') }),
    asks('7', 'workbench_memory_propose', { name: 'x' }), answers('7', { ok: false, duplicate: true, existingId: 'gone', existingScope: 'project', existingName: 'N gone' }), asks('8', 'workbench_memory_propose', { name: 'y' }), answers('8', { ok: true, proposalId: 'p1', proposal: { scope: 'project', name: 'y' } }),
    asks('9', 'workbench_memory_read', { id: 'unknown' }), answers('9', { ok: false, code: 'memory_not_found', error: 'no' })];
  const copy = JSON.stringify(rows); assert.equal(sent({}, rows), rows, 'nothing was taken away: the very same rows');
  const out = sent(away, rows); assert.equal(JSON.stringify(rows), copy, 'what is stored stays as it is');
  assert.deepEqual(out.map(row => [row.role, row.tool_call_id, row.tool_calls?.[0].id]), rows.map(row => [row.role, row.tool_call_id, row.tool_calls?.[0].id]));
  const held = out.flatMap((row, i) => (row === rows[i] ? [] : [row.tool_call_id])); assert.deepEqual(held, ['1', '3', '5', '6', '7']);
  for (const id of ['1', '5', '6', '7']) { const said = out.find(row => row.tool_call_id === id).content; assert.equal(JSON.parse(said).withheld, true); assert.doesNotMatch(said, /[NDB] gone/); }
  const list = JSON.parse(out.find(row => row.tool_call_id === '3').content); assert.deepEqual([list.count, list.withheld, list.memories.map(row => row.id)], [1, 1, ['stays']]);
  assert.equal(JSON.stringify(sent(away, rows)), JSON.stringify(out), 'the same text each time');
  // Memory off, or another list chosen by hand.
  const off = sent({ memoriesExplicit: true, memories: [] }, rows); assert.doesNotMatch(JSON.stringify(off), /[NDB] (?:gone|stays)/);
  const fixed = sent({ memoriesExplicit: true, memories: [{ id: 'stays', scope: 'project' }] }, rows); assert.doesNotMatch(JSON.stringify(fixed), /[NDB] gone/); assert.match(JSON.stringify(fixed), /B stays/);
  // The note has been moved and has another id by now, the answer is older: still the same note.
  const moved = sent({ memoryExclusions: [{ id: 'gone', scope: 'global', born: '2026-01-01T00:00:00.000Z' }] }, rows, library({ id: 'gone', scope: 'global', createdAt: '2026-01-01T00:00:00.000Z' })); assert.doesNotMatch(JSON.stringify(moved), /[NDB] gone/);
});

test('answers of older versions and shortened ones: nothing that cannot be told apart goes out', () => {
  const away = { memoryExclusions: [{ id: 'gone', scope: 'project' }] }, lib = library({ id: 'gone', createdAt: '2026-01-01' }, { id: 'stays', createdAt: '2026-01-02' });
  const ask = (name, args, content) => JSON.stringify(sent(away, [asks('1', name, args), answers('1', content)], lib)), SECRET = /secret/;
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, { ok: true, memory: { id: 'gone', scope: 'project', body: 'secret' } }), SECRET, 'no time in it');
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, '[已省略:{"ok":true,"memory":{"id":"gone","scope":"project","name":"secret'), SECRET, 'cut');
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, '[已省略:secret'), SECRET, 'cut so short that only the question has the id');
  assert.match(ask('workbench_memory_read', { id: 'stays' }, '[已省略:secret'), SECRET, 'another note');
  assert.doesNotMatch(ask('workbench_memory_list', {}, '[已省略:secret'), SECRET, 'a list of which nobody can say what stood in it');
  assert.doesNotMatch(ask('workbench_memory_list', {}, '{"ok":true,"memories":[{"id":"stays"},{"id":"gone","name":"secret"'), SECRET);
  // What observation_recall gave back in an older version: the answer as text in an answer, or a later part of it.
  const again = content => JSON.stringify(sent(away, [asks('1', 'workbench_memory_read', { id: 'gone' }), answers('1', '[已省略:x'), asks('2', 'observation_recall', { rawRef: 'history:1:x' }), answers('2', content)], lib)), inner = JSON.stringify({ ok: true, memory: { id: 'gone', scope: 'project', body: 'secret' } });
  assert.doesNotMatch(again({ ok: true, content: inner }), SECRET); assert.doesNotMatch(again({ ok: true, toolCallId: '1', content: 'the second half with the secret' }), SECRET); assert.match(again({ ok: true, toolCallId: '9', content: 'a page with a secret' }), SECRET);
});

test('taken away while a turn is under way: its next request has neither the sentence nor what was read, and the one after has it again when it is given back', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'a' }), kept = await note(cwd, 'kept'); const one = await note(cwd, 'one'); await change(session.id, cwd, 'give', one); await change(session.id, cwd, 'give', kept);
  const asked = script(() => toolCallFrames([{ name: 'workbench_memory_read', args: { id: 'one', scope: 'project' }, id: 'r1' }, { name: 'workbench_memory_read', args: { id: 'kept', scope: 'project' }, id: 'r2' }]),
    async () => { await change(session.id, cwd, 'take', one); return toolCallFrames('workbench_memory_list', {}, 'l1'); }, async () => { await change(session.id, cwd, 'allow', one); return toolCallFrames('workbench_memory_list', {}, 'l2'); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'work on it', source: 'http', onEvent() {} });
  assert.equal(asked.length, 4); assert.match(all(asked[0]), /says only-on-tuesdays-one/); assert.match(textOf(rowsOf(asked[1], 'tool')[0]), /Body only-on-tuesdays-one/);
  assert.doesNotMatch(all(asked[2]), /only-on-tuesdays-one/, 'the request right after it was taken away'); assert.match(all(asked[2]), /Body only-on-tuesdays-kept/); asked.forEach(paired);
  assert.equal(rowsOf(asked[2], 'tool').length, 3); assert.match(textOf(rowsOf(asked[2], 'tool')[0]), /"withheld":true/);
  assert.match(textOf(rowsOf(asked[3], 'tool')[0]), /Body only-on-tuesdays-one/, 'given back: what was read counts again');
  // In the next turn as well, and the stored conversation has it as it was.
  await change(session.id, cwd, 'take', one); const later = script(() => null); await app.runSessionTurn({ sessionId: session.id, message: 'and then', source: 'http', onEvent() {} });
  assert.doesNotMatch(all(later[0]), /only-on-tuesdays-one/); assert.match(JSON.stringify((await app.loadSession(session.id)).providerHistory), /only-on-tuesdays-one/);
});

test('a helper: taken away between two of its requests, both the core memory in its prompt and what it read', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'b' }), rule = await note(cwd, 'rule', { type: 'preference', core: true }), one = await note(cwd, 'one'), config = await app.readConfig();
  const asked = script(() => readCall('one'), async () => { await change(session.id, cwd, 'take', rule); await change(session.id, cwd, 'take', one); return readCall('rule', 'again'); }, () => null);
  const done = await app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_h1', toolTier: 'read', maxIters: 6, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300)); assert.equal(asked.length, 3);
  assert.match(textOf(rowsOf(asked[1], 'system')[0]), /\[rule\]/); assert.match(textOf(rowsOf(asked[1], 'tool')[0]), /Body only-on-tuesdays-one/);
  assert.doesNotMatch(textOf(rowsOf(asked[2], 'system')[0]), /only-on-tuesdays-rule/); assert.doesNotMatch(all(asked[2]), /only-on-tuesdays/); paired(asked[2]);
  // Who cannot be asked what the person took away is given nothing.
  const blind = script(() => null); await app.runSubAgent({ parentSession: { id: 'sess_0000000000000001', cwd }, provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_h2', toolTier: 'read', maxIters: 2, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  assert.doesNotMatch(all(blind[0]), /only-on-tuesdays/);
});

test('a step of a workflow that waits for its turn: what was taken away meanwhile is not in its first request; the rest stands next to the task, before the form of the answer', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'c' }), config = await app.readConfig(), zebra = await note(cwd, 'zebra', { description: 'zebra stripes ' + MARK + 'zebra' }); await note(cwd, 'zebra-two', { description: 'zebra stripes ' + MARK + 'two' });
  const run = async (nodes, meanwhile) => {
    const hold = await app.acquireResourceLease('somebody', [app.normalizeAgentResource('file:' + path.join(cwd, 'x.txt'), cwd)], undefined, null, 0, null, { lifetime: true }), asked = script(() => textFrames('{"colour":"grey"}')); let waits; const waiting = new Promise(done => { waits = done; });
    const going = app.runAgentWorkflow({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, maxNodes: 2, onEvent: event => { if (event.type === 'agent_resource' && event.state === 'waiting') waits(); }, nodes, permModeOverride: 'bypass', parentEngine: 'openai', parentModel: 'm' });
    await waiting; await meanwhile(); app.releaseResourceLease(hold); await going; return asked;
  };
  const node = { id: 'n1', task: 'zebra stripes', toolTier: 'read', resources: ['file:x.txt'], outputSchema: { type: 'object', properties: { colour: { type: 'string' } } } };
  const before = await run([node], async () => {}), task = textOf(rowsOf(before[0], 'user')[0]); assert.match(task, /only-on-tuesdays-zebra/); assert.match(task, /only-on-tuesdays-two/); assert.ok(task.indexOf('</workbench-memory>') < task.indexOf('JSON Schema') && task.indexOf('zebra stripes') < task.indexOf('<workbench-memory>'), task.slice(0, 1500));
  const after = await run([node], () => change(session.id, cwd, 'take', zebra)); assert.doesNotMatch(all(after[0]), /only-on-tuesdays-zebra/); assert.match(all(after[0]), /only-on-tuesdays-two/);
  // The same for a step that Claude Code does.
  await change(session.id, cwd, 'allow', zebra); fs.rmSync(SAID, { force: true }); const program = { ...node, engine: 'claude', toolTier: 'read' };
  await run([program], async () => {}); assert.match(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-zebra/); fs.rmSync(SAID, { force: true });
  await run([program], () => change(session.id, cwd, 'take', zebra)); assert.doesNotMatch(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-zebra/); assert.match(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-two/);
});

const SUMMARY = '## 任务\n整理\n## 已确认的事实\n一\n## 已修改的文件\n无\n## 当前执行状态\n已完成：一\n正在进行：无\n阻塞：无\n下一步：无\n## 待办\n无\n'.repeat(3);
test('a summary is written from the same conversation that is sent, and thrown away if a memory was taken away while it was written', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'd' }), one = await note(cwd, 'one'), config = await app.readConfig(), provider = config.providers[0];
  const history = [{ role: 'user', content: 'start' }, asks('1', 'workbench_memory_read', { id: 'one', scope: 'project' }), answers('1', { ok: true, memory: { id: 'one', scope: 'project', body: 'Body ' + MARK + 'one', createdAt: one.createdAt } }), { role: 'assistant', content: 'read' }];
  const write = async meanwhile => { const asked = script(async () => { await meanwhile?.(); return textFrames(SUMMARY); }); return { done: await app.providerSummaryCall(provider, history, { config, model: 'fake-model', privacyHistoryOwner: session, memoryOwner: session, promptOverride: 'Summarize.' }), asked }; };
  const first = await write(); assert.equal(first.done.ok, true, JSON.stringify(first.done).slice(0, 300)); assert.match(JSON.stringify(first.asked), /only-on-tuesdays-one/);
  const cut = await write(() => change(session.id, cwd, 'take', one)); assert.equal(cut.done.ok, false); assert.match(cut.done.error, /taken away/);
  const after = await write(); assert.equal(after.done.ok, true); assert.doesNotMatch(JSON.stringify(after.asked), /only-on-tuesdays-one/);
  // The one that goes on asking behind the last request.
  await change(session.id, cwd, 'allow', one); const ask = async meanwhile => { app.summaryRequestBuilders.set(session, async () => ({ url: fake.url + '/v1/chat/completions', headers: {}, body: { model: 'fake-model', stream: false, messages: [{ role: 'user', content: 'x' }] } })); script(async () => { await meanwhile?.(); return textFrames(SUMMARY); }); app.__eval('validateStructuredSummary = () => true');
    return app.prefixSummaryCall(session, provider, history, { model: 'fake-model', config, auxCtx: { trigger: 't' }, upto: history.length, targetTokens: 500, promptTokensEst: 10 }); };
  const whole = await ask(); assert.equal(whole.ok, true, JSON.stringify(whole).slice(0, 400)); assert.equal((await ask(() => change(session.id, cwd, 'take', one))).ok, false);
  // Of a conversation of a helper: what counts is the thread it works for.
  const asked = script(() => textFrames(SUMMARY)); await app.providerSummaryCall(provider, history, { config, model: 'fake-model', privacyHistoryOwner: {}, memoryOwner: session, promptOverride: 'Summarize.' }); assert.ok(asked.length); assert.doesNotMatch(JSON.stringify(asked), /only-on-tuesdays-one/);
});

test('what a memory tool gave back is not recalled, not found by a search, not named with a reference, and not shown by a tool that reads threads', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'e' }), long = 'x'.repeat(3000);
  const history = [asks('1', 'workbench_memory_read', { id: 'one' }), answers('1', { ok: true, memory: { id: 'one', scope: 'project', body: MARK + 'one' + long } }), asks('2', 'file_read', { path: 'a' }), answers('2', { ok: true, content: 'a page ' + long })], config = { ...await app.readConfig(), runtimeObservationReducerV1: true, runtimeObservationRecallV1: true };
  const prefix = await app.writeHistorySnapshot(session.id, 1, history, true), ref = i => prefix + ':' + i + ':' + require('node:crypto').createHash('sha256').update(history[i].content).digest('hex').slice(0, 16);
  assert.match(prefix, /^history:1:/); assert.equal((await app.rehydrateObservation(session.id, ref(1))).error, 'memory answer'); assert.equal((await app.rehydrateObservation(session.id, ref(3))).ok, true);
  const index = app.buildCompactionToolIndex(history, { rawRefPrefix: prefix, rawRefLookup: new Map([[ref(1), 'history:v2:' + 'a'.repeat(32) + '.a.b.c'], [ref(3), 'history:v2:' + 'b'.repeat(32) + '.a.b.c']]), config }); assert.match(index, /- file_read [^\n]*rawRef=history:v2:b/); assert.match(index, /- workbench_memory_read/); assert.doesNotMatch(index, /history:v2:a/);
  const shown = app.stewardToolCallText({ name: 'workbench_memory_read', input: { id: 'one' }, result: { ok: true, memory: { body: MARK + 'one' } } }); assert.doesNotMatch(shown, /only-on-tuesdays/); assert.match(app.stewardToolCallText({ name: 'file_read', input: {}, result: { content: 'a page' } }), /a page/);
});

test('Claude Code: taken away while the message is prepared - it is in no part of it, and the message says so; a command is told beside it', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'f' }), one = await note(cwd, 'one'), rule = await note(cwd, 'rule', { type: 'preference', core: true }); await change(session.id, cwd, 'give', one);
  await app.mutateSession(session.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; });
  const say = async message => { fs.rmSync(SAID, { force: true }); await app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent() {} }); return { said: fs.readFileSync(SAID, 'utf8'), system: String(JSON.parse(fs.readFileSync(ARGS, 'utf8'))[JSON.parse(fs.readFileSync(ARGS, 'utf8')).indexOf('--append-system-prompt') + 1]) }; };
  const first = await say('hello'); assert.match(first.said, /only-on-tuesdays-one/); assert.match(first.said, /\[rule\]/); assert.doesNotMatch(first.said, /拿掉了/);
  // The last thing before the program starts.
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'take-away', timeoutMs: 2000, beforeModelCall: async () => { app.AgentLoopHooks.unregisterAgentLoopHook('take-away'); await change(session.id, cwd, 'take', one); await change(session.id, cwd, 'take', rule); } });
  const second = await say('go on'); assert.match(second.said, /go on/); assert.doesNotMatch(second.said, /only-on-tuesdays/); assert.match(second.said, /拿掉了[^\n"]*one[^\n"]*rule/);
  const command = await say('/review'); assert.match(JSON.parse(command.said).message.content[0].text, /^\/review/); assert.match(command.system, /拿掉了[^\n]*one, rule/); assert.doesNotMatch((await say('plain')).system, /拿掉了/);
  // More than there is room for in the system text: all earlier ones are out. In a message every one of them is named.
  await app.mutateSession(session.id, live => { live.memoryExclusions = Array.from({ length: 200 }, (_, i) => ({ id: 'taken-away-long-ago-' + i, scope: 'project' })); }, { saveOpts: { threadMemory: true } });
  const many = await say('/review'); assert.match(many.system, /200 条记忆[^\n]*一律不算数/); const named = (await say('on')).said; for (const i of [0, 21, 199]) assert.ok(named.includes('taken-away-long-ago-' + i), String(i));
  await change(session.id, cwd, 'off'); assert.match((await say('/review')).system, /关闭工作台记忆/);
});
