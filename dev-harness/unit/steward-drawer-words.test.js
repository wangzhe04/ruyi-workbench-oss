'use strict';
// What the user types into the steward's right column is either in the thread or reported as not sent. "Sent" while the
// words are nowhere loses them; "not sent" while they are in the thread makes the user send them twice.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const { startFakeProvider, textFrames, usageFrame } = require('../lib/fake-openai-provider');
const { sayTo } = require('../lib/say-in-process');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-drawer-words-'));
const [data, work] = ['data', 'work'].map(name => path.join(root, name));
for (const dir of [data, work]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data));
const textOf = m => typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content || '');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let fake, app, config, steward;
before(async () => {
  fake = await startFakeProvider({ handler: req => /SLOW/.test(textOf(req.messages.findLast(m => m.role === 'user')))
    ? { frames: Array.from({ length: 600 }, () => textFrames('x', { finish: null })[0]).concat(textFrames('end')), delayMs: 100 } : [...textFrames('fine.'), usageFrame(8, 4)] });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: 'f', permissionMode: 'auto', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, subagentMaxPerTurn: 0,
    defaultWorkspace: work, workspaces: [{ path: work, write: true }], stewardEnabledV1: true, stewardPollMs: 120000, stewardThreadBriefV1: false, stewardMaxParallelThreads: 1,
    providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'M' }] }] }));
  app = loadServerInternals(['ThreadHooks', 'saveSession', 'StewardHooks', 'readConfig', 'ensureStewardSession', 'loadSession', 'createSession', 'runSessionTurn', 'turnSettlers', 'turnOutcomePending', 'stewardLaunchingTurns',
    'stewardArbiterWait', 'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'stewardThreadStateFromHead', 'killAllMcpClients', 'flushWorkbenchLogs'], { withEval: true });
  config = await app.readConfig(); steward = (await app.ensureStewardSession(config)).session;
});
// See steward-continue-scope.test.js: the server of the desktop component keeps this process alive.
after(async () => { await app?.StewardHooks.stopInbox?.(); app?.killAllMcpClients(); await app?.flushWorkbenchLogs(); await fake?.close(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

async function quiet(id) {
  for (let i = 0; i < 1200 && (app.turnSettlers.has(id) || app.turnOutcomePending.has(id) || app.stewardLaunchingTurns.has(id)); i++) await sleep(25);
  await sleep(50);
  return app.loadSession(id);
}
async function finished(title) {
  const session = await app.createSession({ title, cwd: work });
  await app.runSessionTurn({ sessionId: session.id, message: 'first', source: 'http', onEvent() {} });
  await quiet(session.id);
  return session.id;
}
const type = (sessionId, message) => sayTo(app, sessionId, message);
const has = (session, words) => session.messages.some(m => m.role === 'user' && textOf(m).includes(words));
const stateOf = session => app.stewardThreadStateFromHead(session).state;

test('words that arrive are reported as sent, also when a later step of the turn fails', async () => {
  const id = await finished('one');
  assert.equal((await type(id, 'plain words')).ok, true);
  assert.ok(has(await quiet(id), 'plain words'));
  app.__eval("globalThis.__roles = getAgentRoleLibrary; getAgentRoleLibrary = async () => { throw new Error('unreadable') }");
  try {
    const answer = await type(id, 'saved before the error');
    assert.ok(has(await quiet(id), 'saved before the error'));
    assert.equal(answer.ok, true, 'they are in the thread, so they must not be sent again');
    assert.equal(answer.channel, 'turn');
  } finally { app.__eval('getAgentRoleLibrary = globalThis.__roles; delete globalThis.__roles'); }
});

test('words that never got in are reported as not sent, and the last turn keeps its record', async () => {
  const id = await finished('two'), before = await app.loadSession(id);
  app.__eval("globalThis.__turn = runOpenAiTurn; runOpenAiTurn = async () => { throw new Error('cannot start') }");
  try {
    const answer = await type(id, 'lost words');
    assert.deepEqual([answer.ok, answer.error], [false, 'thread.not_started']);
    assert.match(answer.message, /cannot start/);
  } finally { app.__eval('runOpenAiTurn = globalThis.__turn; delete globalThis.__turn'); }
  const now = await quiet(id);
  assert.equal(has(now, 'lost words'), false);
  assert.deepEqual([now.stewardLastTurn, stateOf(now)], [before.stewardLastTurn, 'done']);
});

test('words that were accepted into the queue and then never ran stand in the thread as stopped', async () => {
  const id = await finished('three'), busy = await finished('busy');
  const slow = app.runSessionTurn({ sessionId: busy, message: 'SLOW', source: 'http', onEvent() {} });
  for (let i = 0; i < 200 && !app.sessionExecutionSnapshot(busy); i++) await sleep(25);
  await sleep(300);
  const answer = await type(id, 'waiting words');
  assert.equal(answer.ok, true);
  assert.ok(app.stewardArbiterWait(id), 'the thread waits for its turn');
  app.requestSessionExecutionStop(id, app.sessionExecutionSnapshot(id), 'stopped');
  const now = await quiet(id);
  assert.deepEqual(now.messages.slice(-2).map(m => [m.role, m.content, m.source]), [['user', 'waiting words', undefined], ['assistant', '', 'aborted']]);   // 3.3: accepted words are kept (13br keepWords)
  assert.deepEqual([now.stewardLastTurn?.ok, now.launchedBy, stateOf(now)], [false, undefined, 'stopped']);
  app.requestSessionExecutionStop(busy, app.sessionExecutionSnapshot(busy), 'stopped');
  await slow;
});

test('what the person typed is their own: the mark of outside content goes, a memory may quote it, the steward has not taken over the thread', async () => {
  const id = await finished('four'), marked = await app.loadSession(id);
  marked.stewardTaint = { by: 'web_fetch', at: 'x', turnSeq: 1 };
  await app.saveSession(marked);
  assert.equal((await type(id, 'typed by my own hand')).channel, 'turn');
  const now = await quiet(id), said = now.messages.findLast(m => m.role === 'user');
  assert.deepEqual([said.meta?.origin, now.stewardTaint, now.launchedBy], [undefined, undefined, undefined]);
  const ctx = { session: steward, sessionId: steward.id, config, trigger: 'user' };
  const noted = await app.StewardHooks.memoryWrite({ kind: 'preference', text: 'The user types by hand', sourceRef: { sessionId: id, turnSeq: said.turnSeq, quote: 'typed by my own hand' } }, ctx);
  assert.equal(noted.ok, true, noted.error);
});
