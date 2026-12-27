'use strict';
// Accepted words end up in the thread, whatever becomes of their turn (3.3; 13br keepWords, 13d `accepted`). While a turn waits for
// a place its words are only in the memory of the server. Stopped there, or failed before an engine had them, they used to vanish.
require('../lib/self-isolate-home');
const { test, before, after, afterEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-accepted-words-'));
for (const key of ['WIN_CLAUDE_WORKBENCH_HOME', 'RUYI_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK);
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, defaultWorkspace: WORK, workspaces: [{ path: WORK, read: true, write: true, execute: true }], stewardEnabledV1: true, schedulerEnabledV1: false, stewardThreadBriefV1: false,
  includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardMaxParallelThreads: 1 }));
const s = loadServerInternals(['openThread', 'loadSession', 'runSessionTurn', 'handleApi', 'RUNTIME', 'writeConfig', 'readConfig', 'turnSettlers', 'turnOutcomePending', 'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'stewardThreadStateFromHead',
  'rewindSession', 'saveSession', 'flushWorkbenchLogs'], { withEval: true });
const wait = ms => new Promise(go => setTimeout(go, ms));
async function until(look, tries = 400) { for (let i = 0; i < tries; i++) { const value = await look(); if (value) return value; await wait(25); } return null; }
const held = new Map(), asked = [], answers = [];   // what the model got: the sentences of the person, and what is written as its own
let fake, server;
before(async () => {
  fake = await startFakeProvider({ async handler(r) {
    const said = r.messages.filter(m => m.role === 'user').map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))); asked.push(said); answers.push(r.messages.filter(m => m.role === 'assistant').map(m => m.content));
    const slow = /slow-\w+/.exec(said.at(-1) || '')?.[0]; if (slow) await new Promise(go => held.set(slow, go));
    return textFrames('好');
  } });
  const provider = { id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }] };
  await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'f', providers: [provider] });
  s.RUNTIME.token = 't'; server = require('node:http').createServer((req, res) => s.handleApi(req, res, req.url.split('?')[0])); await new Promise(done => server.listen(0, '127.0.0.1', done));
});
afterEach(async () => { for (const go of held.values()) go(); held.clear(); for (const id of [...s.turnSettlers.keys()]) stop(id); await until(() => !s.turnSettlers.size); });   // one that fails leaves nothing behind for the next
after(async () => { for (const go of held.values()) go(); server.closeAllConnections(); server.close(); await fake.close(); await s.flushWorkbenchLogs(); fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const read = async (id, view = '') => (await fetch(`http://127.0.0.1:${server.address().port}/api/sessions/${id}${view}`, { headers: { 'x-wcw-token': 't' } })).json();
const thread = title => s.openThread({ by: 'user', title, cwd: WORK });
const turn = (id, message, more = {}) => { const events = []; const run = s.runSessionTurn({ sessionId: id, message, source: 'http', onEvent: event => events.push(event), ...more }); run.events = events; return run; };
const rows = async id => (await s.loadSession(id)).messages.filter(m => m.role !== 'system').map(m => [m.role, m.content, m.turnSeq, ...(m.overtaken ? ['overtaken'] : []), ...(m.source === 'aborted' ? ['stopped'] : [])]);
const quiet = id => until(() => !s.turnSettlers.has(id) && !s.turnOutcomePending.has(id));
// One thread works and holds the only place; the other one waits.
async function busy(word) { const other = await thread('占着的'), run = turn(other.id, word); assert.ok(await until(() => held.has(word)), 'the control: it works'); return async () => { held.get(word)(); await run; await quiet(other.id); }; }
const stop = id => s.requestSessionExecutionStop(id, s.sessionExecutionSnapshot(id), 'stopped');

test('stopped while the turn waits for a place: the sentence stands in the thread as stopped, with its files, once', async () => {
  const free = await busy('slow-a'), { id } = await thread('等位的'), file = { id: 'f1', name: '说明.txt', path: path.join(WORK, '说明.txt'), size: 3 }; fs.writeFileSync(file.path, '字');
  const run = turn(id, '等位时说的', { attachments: [file], sendId: 'first' });
  const waiting = await until(async () => { const got = await read(id); return got.relay?.wait ? got : null; });
  assert.deepEqual(waiting.accepted, [{ text: '等位时说的', files: ['说明.txt'], fileIds: ['f1'] }], 'the page can tell that they are its own words');
  assert.equal(waiting.sendId, 'first'); assert.equal((await read(id, '?view=transcript')).sendId, 'first');
  assert.deepEqual((await read(id, '?view=live')).accepted, waiting.accepted); assert.deepEqual(waiting.session.messages, []);
  assert.equal(stop(id).queuedStopped, true); await run; await quiet(id);
  assert.deepEqual(await rows(id), [['user', '等位时说的', 1], ['assistant', '', 1, 'stopped']]);
  const kept = await s.loadSession(id); assert.equal(kept.messages[0].attachments[0].name, '说明.txt'); assert.equal(kept.turnSeq, 1);
  assert.equal(kept.messages[0].sendId, 'first');
  assert.equal(run.events.at(-1).aborted, true); assert.equal((await read(id)).accepted, undefined);
  await free();
  // The next answer knows them, and they can be taken back.
  asked.length = 0; await turn(id, '接着说'); await quiet(id);
  // They reach the model as something that was stopped, with the file, not as a task that still waits for it.
  const seen = asked.find(said => said.at(-1).includes('接着说')); assert.ok(seen?.some(text => text.includes('等位时说的') && text.includes('说明.txt')), JSON.stringify(asked).slice(0, 400));
  assert.ok(answers.some(rows => rows.some(text => text === '[stopped before answering]')), JSON.stringify(answers).slice(0, 300));
  const back = await s.rewindSession(id, 1, false); assert.equal(back.ok, true, JSON.stringify(back).slice(0, 200)); assert.deepEqual(await rows(id), []);
});

// An engine counts the turn and adds the sentence in memory, and saves them some steps later. A stop in between stored nothing.
const gates = {}; global.__acceptedWordsStep = async step => { const gate = gates[step]; if (gate) { gate.reached(); await gate.open; } };
for (const [engine, step] of [['the provider engine', 'journalRevertNoticesPeek'], ['Claude Code', 'maybeAutoCompactAgentSession']]) test(`stopped after the turn was counted, before it was saved: ${engine}`, async () => {
  s.__eval(`{ const real = ${step}; ${step} = async (...a) => { await __acceptedWordsStep('${step}'); return real(...a); }; }`);
  let go, reached; const there = new Promise(done => { reached = done; }); gates[step] = { reached, open: new Promise(done => { go = done; }) };
  try {
    const { id } = await thread('差一步存下');
    if (engine === 'Claude Code') { process.env.WCW_FAKE_CLAUDE = __filename; const session = await s.loadSession(id); Object.assign(session, { engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' }, engineRouteScope: 'thread' }); await s.saveSession(session); }
    const run = turn(id, '差一步存下的话'); await Promise.race([there, run]);
    assert.ok(s.turnSettlers.has(id), 'the control: it is held at that step'); stop(id); go(); await run; await quiet(id);
    assert.deepEqual(await rows(id), [['user', '差一步存下的话', 1], ['assistant', '', 1, 'stopped']]);
  } finally { go(); delete gates[step]; delete process.env.WCW_FAKE_CLAUDE; }
});

test('words that are only files are kept too, and the model hears of the files', async () => {
  const free = await busy('slow-d'), { id } = await thread('只有文件的'), file = { id: 'f2', name: '表.txt', path: path.join(WORK, '表.txt'), size: 3 }; fs.writeFileSync(file.path, '表');
  const run = turn(id, undefined, { attachments: [file] }), waiting = await until(async () => { const got = await read(id); return got.relay?.wait ? got : null; });
  assert.deepEqual(waiting?.accepted, [{ text: '', files: ['表.txt'], fileIds: ['f2'] }], 'the control: it waits'); stop(id); await run; await quiet(id);
  assert.deepEqual((await s.loadSession(id)).messages.map(m => [m.role, m.content, m.attachments?.[0]?.name]), [['user', '', '表.txt'], ['assistant', '', undefined]]);
  await free(); asked.length = 0; await turn(id, '看一下'); await quiet(id);
  assert.ok(asked.some(said => said.some(text => text.includes('表.txt')) && said.at(-1).includes('看一下')), JSON.stringify(asked).slice(0, 300));
});

// The turn is saved and lets go while the thread is being read: the answer must not say that nobody has the words.
test('a read that began before the save says at least that somebody has the words', async () => {
  const { id } = await thread('正好存完'), entry = { driverRunId: 'r', sessionId: id, turnSeqAtStart: 0, phase: 'running', userWords: [{ content: '正好存完的话', attachments: [], createdAt: new Date().toISOString() }] };
  s.turnSettlers.set(id, entry); s.__eval(`{ const real = loadSession; loadSession = async (...a) => { const got = await real(...a); if (globalThis.__letGo) globalThis.__letGo(); return got; }; }`);
  global.__letGo = () => { s.turnSettlers.delete(id); };
  try { assert.deepEqual((await read(id)).accepted, [{ text: '正好存完的话', files: [] }]); } finally { delete global.__letGo; s.turnSettlers.delete(id); }
  assert.equal((await read(id)).accepted, undefined);
});

test('two sentences, the second takes over, then stop: both stand there once, as one turn', async () => {
  const free = await busy('slow-b'), { id } = await thread('连着说两句');
  const first = turn(id, '第一句'); assert.ok(await until(() => s.turnSettlers.has(id))); await wait(100);
  const second = turn(id, '第二句'); assert.ok(await until(async () => (await read(id)).accepted?.length === 2));
  stop(id); await Promise.all([first, second]); await quiet(id);
  assert.deepEqual(await rows(id), [['user', '第一句', 1, 'overtaken'], ['user', '第二句', 1], ['assistant', '', 1, 'stopped']]);
  await free();
});

test('an address that cannot be used: the sentence stands there with the reason, unless the caller still holds it', async () => {
  for (const holds of [false, true]) {
    const session = await s.loadSession((await thread(holds ? '右栏自己留着' : '工作台说的')).id);
    Object.assign(session, { engineRoute: { engine: 'openai', providerId: 'gone', model: 'm' }, engineRouteScope: 'thread' }); await s.saveSession(session);
    const run = turn(session.id, '发给没了的地址', holds ? { callerHolds: () => true } : {}); await run; await quiet(session.id);
    assert.ok(run.events.some(event => event.type === 'error'), JSON.stringify(run.events.map(event => event.type)));
    const got = await rows(session.id);
    if (holds) { assert.deepEqual(got, []); continue; }
    assert.deepEqual(got[0], ['user', '发给没了的地址', 1]); assert.equal(got.length, 2); assert.match(got[1][1], /^这一回合没有开始。.+gone/);
    assert.equal((await s.loadSession(session.id)).stewardLastTurn?.ok, false, 'a failed start is no finished turn');
  }
});

test('a turn that begins has its words in the thread once, and nothing is announced as waiting any more', async () => {
  const { id } = await thread('平常的'), run = turn(id, 'slow-c'); assert.ok(await until(() => held.has('slow-c')));
  assert.equal((await read(id)).accepted, undefined); held.get('slow-c')(); await run; await quiet(id);
  assert.deepEqual((await rows(id)).map(row => row.slice(0, 2)), [['user', 'slow-c'], ['assistant', '好']]);
});
