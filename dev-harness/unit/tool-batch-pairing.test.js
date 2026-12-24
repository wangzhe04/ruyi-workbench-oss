'use strict';
// One answer of a model may ask for several tools: a batch. Strict providers want exactly one answer for each call, right behind
// the request, and refuse the whole conversation for good when one is missing. So both loops, the main conversation (09) and the
// sub-agents (08), run through random batches here: size, kind of call, repeated and missing ids, and a loop guard, an
// interjection, a Stop or an abort at a random place. A strict provider judges every request as it goes over the wire.
// A failure names its seed. PAIRING_SEED=<n> runs one case, PAIRING_CASES=<n> more of them.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const { startFakeProvider, textFrames, usageFrame } = require('../lib/fake-openai-provider');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-batch-'))), work = path.join(root, 'work'), data = path.join(root, 'data');
for (const dir of [work, data]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data));
let app, fake, plan, provider, config;
const CASES = Number(process.env.PAIRING_CASES) || 24, ONLY = Number(process.env.PAIRING_SEED) || 0;
before(async () => {
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(work, `f${i}.txt`), 'content ' + i);
  fake = await startFakeProvider({ handler: req => plan.next(req) });
  provider = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url + '/v1', apiKey: 'k', model: 'fake-model', models: ['fake-model'], enabled: true };
  config = { privacyModeV1: 'off', defaultWorkspace: work, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], permissionMode: 'bypass',
    stewardEnabledV1: false, agentAutoWake: false, providers: [provider], activeProvider: 'fake' };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
  app = loadServerInternals(['createSession', 'loadSession', 'runSessionTurn', 'runSubAgentCore', 'activeChildren', 'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'flushWorkbenchLogs']);
});
after(async () => { await fake.close(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); });

// What a strict provider checks. Returns the first thing that is wrong.
function wrong(messages) {
  const seen = new Set();
  for (let i = 0; i < messages.length; i++) {
    const row = messages[i];
    if (row.role === 'tool') return `row ${i}: an answer that nobody asked for (${row.tool_call_id})`;
    if (row.role !== 'assistant' || !row.tool_calls?.length) continue;
    const ids = row.tool_calls.map(call => String(call.id ?? ''));
    for (const id of ids) { if (!id) return `row ${i}: a call without an id`; if (seen.has(id)) return `row ${i}: the id ${id} twice`; seen.add(id); }
    const open = new Set(ids);
    for (const id of ids) {
      const answer = messages[++i];
      if (answer?.role !== 'tool') return `row ${i}: ${answer ? answer.role : 'the end'} where an answer for ${[...open]} belongs`;
      if (!open.delete(String(answer.tool_call_id))) return `row ${i}: a second or foreign answer (${answer.tool_call_id}), still open: ${[...open]}`;
    }
  }
  return '';
}
// A small random generator with a seed (mulberry32).
function dice(seed) {
  let a = seed >>> 0;
  const next = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const upTo = n => Math.floor(next() * n);
  return { upTo, one: list => list[upTo(list.length)], chance: p => next() < p };
}
const KINDS = {
  read: die => ['file_read', { path: path.join(work, `f${die.upTo(6)}.txt`) }],
  missing: die => ['file_read', { path: path.join(work, `none${die.upTo(3)}.txt`) }],
  list: () => ['file_list', { path: work }],
  again: () => ['file_write', { path: path.join(work, 'same.txt'), content: 'same' }],
  cut: () => ['file_read', '{"path": "C:/wor'],
  unknown: () => ['no_such_tool', {}],
  todo: () => ['todo_write', { items: [{ content: 'a', status: 'pending' }] }],
  search: () => ['tool_search', { query: 'read a file' }],
  open: () => ['tool_open', { names: ['file_read'] }],
  wrapped: die => ['tool_invoke_read', { name: 'file_read', arguments: { path: path.join(work, `f${die.upTo(6)}.txt`) } }],
  wrappedTodo: () => ['tool_invoke_read', { name: 'todo_write', arguments: { items: [{ content: 'b', status: 'pending' }] } }],
  handed: () => ['tool_call', { name: 'file_list', arguments: { path: work } }],
  nothing: () => ['file_write', 'null'],
};
// The script of one case: one to three batches and then an answer, and what happens after the n-th result.
function draw(seed, interrupts) {
  const die = dice(seed), ids = die.one(['fresh', 'fresh', 'restart', 'twice', 'none']), looping = die.chance(0.35);
  const batches = Array.from({ length: 1 + die.upTo(3) }, () => Array.from({ length: 1 + die.upTo(looping ? 8 : 6) }, () => looping && die.chance(0.8) ? 'again' : die.one(Object.keys(KINDS))));
  const calls = batches.flat().length;
  let made = 0;
  const frames = batches.map(batch => batch.map((kind, i) => {
    const [name, args] = KINDS[kind](die); made++;
    return { index: i, id: ids === 'fresh' ? 'call_' + made : ids === 'restart' ? 'call_' + i : ids === 'twice' ? 'call_' + (i >> 1) : '', name, args: typeof args === 'string' ? args : JSON.stringify(args) };
  }));
  // Not every service streams: some answer in one piece, and then repeated ids reach the loop as they are.
  return { seed, ids, looping, batches, frames, interrupt: die.one(interrupts), at: 1 + die.upTo(calls), finish: die.one(['length', 'tool_calls']), whole: die.chance(0.4) };
}
function script(drawn) {
  let step = 0;
  return { next(req) {
    if (!req.tools.length) return textFrames('no');
    const batch = drawn.frames[step++];
    if (!batch) return [...textFrames('Done. Here is the short answer to the question.'), usageFrame(10, 5)];
    const message = { role: 'assistant', content: null, tool_calls: batch.map(call => ({ index: call.index, ...(call.id ? { id: call.id } : {}), type: 'function', function: { name: call.name, arguments: call.args } })) };
    if (drawn.whole) return { status: 200, json: { id: 'x', object: 'chat.completion', choices: [{ index: 0, message, finish_reason: drawn.finish }] } };
    return [{ id: 'x', choices: [{ index: 0, delta: message, finish_reason: null }] }, { id: 'x', choices: [{ index: 0, delta: {}, finish_reason: drawn.finish }] }, usageFrame(10, 5)];
  } };
}
const about = drawn => `seed ${drawn.seed} (ids ${drawn.ids}${drawn.whole ? ', in one piece' : ''}, ${drawn.interrupt} after ${drawn.at}): ${JSON.stringify(drawn.batches)}`;
// Every request that carries tools went out well, and there were some.
function judged(drawn) {
  const sent = fake.requests.filter(req => req.tools.length);
  assert.ok(sent.length, about(drawn));
  for (const [n, req] of sent.entries()) assert.equal(wrong(req.body.messages), '', `${about(drawn)}\nrequest ${n + 1} of ${sent.length}`);
}
const seeds = count => ONLY ? [ONLY] : Array.from({ length: count }, (_, i) => i + 1);

test('the judge itself: a missing, a doubled, a late and a foreign answer', () => {
  const ask = (...ids) => ({ role: 'assistant', tool_calls: ids.map(id => ({ id })) }), say = id => ({ role: 'tool', tool_call_id: id }), user = { role: 'user' };
  assert.equal(wrong([user, ask('a', 'b'), say('b'), say('a'), user, ask('c'), say('c')]), '');
  for (const bad of [[ask('a', 'b'), say('a')], [ask('a', 'b'), say('a'), user, say('b')], [ask('a', 'b'), say('a'), say('a')], [ask('a'), say('a'), say('a')], [ask('a'), say('b')], [ask('a', 'a'), say('a'), say('a')], [ask('a'), say('a'), ask('a'), say('a')], [say('a')]])
    assert.notEqual(wrong(bad), '', JSON.stringify(bad));
});

test('main conversation: every call has its answer, wherever the batch is interrupted', async () => {
  for (const seed of seeds(CASES)) {
    const drawn = draw(seed, ['nothing', 'interjection', 'stop', 'stop']);
    plan = script(drawn); fake.requests.length = 0;
    const session = await app.createSession({ cwd: work });
    let results = 0;
    const turn = message => app.runSessionTurn({ sessionId: session.id, message, cwd: work, onEvent: event => {
      if (event.type !== 'tool_result' || ++results !== drawn.at) return;
      if (drawn.interrupt === 'interjection') app.activeChildren.get(session.id)?.steerQueue.push({ text: 'One more thing.', mode: 'interrupt' });
      if (drawn.interrupt === 'stop') app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped');
    } });
    await turn('Look at the files.');
    // What the next message of the user finds: the stored conversation goes to the provider again.
    plan = script({ frames: [] });
    await turn('And now?');
    judged(drawn);
    const shown = (await app.loadSession(session.id)).messages.flatMap(row => row.toolCalls || []);
    assert.equal(new Set(shown.map(call => call.id)).size, shown.length, about(drawn) + '\na card twice');
  }
});

test('sub-agent: the same', async () => {
  for (const seed of seeds(CASES * 5)) {   // a sub-agent is quick, and the rare mixtures need many cases
    const drawn = draw(seed, ['nothing', 'nothing', 'abort']), ctrl = new AbortController();
    plan = script(drawn); fake.requests.length = 0;
    let results = 0;
    await app.runSubAgentCore({ parentSession: { id: 'sess_pairing', cwd: work, turnSeq: 1 }, provider, config, task: 'Look at the files.', toolTier: 'exec', maxIters: 8, subagentId: 'sa_' + seed, depth: 1, ctrl, runId: 'run_' + seed,
      onEvent: event => { if (event.type === 'tool_result' && ++results === drawn.at && drawn.interrupt === 'abort') ctrl.abort(); } });
    judged(drawn);
  }
});

test('a Stop during a tool search ends the batch: the calls behind it neither run nor show up as calls', async () => {
  for (const [name, args] of [KINDS.search(), KINDS.open()]) {
    const late = path.join(work, 'late.txt'), drawn = { ids: 'fresh', batches: [], frames: [[{ index: 0, id: 'a', name, args: JSON.stringify(args) }, { index: 1, id: 'b', name: 'file_write', args: JSON.stringify({ path: late, content: 'x' }) }]], finish: 'tool_calls' };
    plan = script(drawn); fake.requests.length = 0;
    const session = await app.createSession({ cwd: work }), seen = [];
    const turn = message => app.runSessionTurn({ sessionId: session.id, message, cwd: work, onEvent: event => {
      if (event.type === 'tool_use') seen.push(event.id);
      if (event.type === 'tool_result' && event.id === 'a') app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped');
    } });
    await turn('Look at the files.');
    plan = script({ frames: [] }); await turn('And now?');
    judged(drawn);
    assert.deepEqual(seen, ['a'], name); assert.equal(fs.existsSync(late), false, name);
    assert.match(JSON.stringify(fake.requests.at(-1).body.messages.find(row => row.tool_call_id === 'b')), /回合已被停止/, name);
  }
});
