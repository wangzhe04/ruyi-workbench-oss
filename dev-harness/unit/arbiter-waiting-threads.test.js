'use strict';
// 165 point 65: a thread that waits for an answer of the person works on nothing. It keeps its folder, but not one of the places for threads that
// run at the same time: five open questions in the night stopped every other thread.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-arbiter-waiting-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['StewardHooks', 'registerUserQuestion', 'clearPendingQuestions', 'createSession', 'readConfig']);
const until = async (look, ms = 15000) => { for (const end = Date.now() + ms; !look() && Date.now() < end;) await new Promise(done => setTimeout(done, 20)); return look(); };

test('65: threads that wait for an answer leave their places to others, but not their folders', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, stewardEnabledV1: true, stewardMaxParallelThreads: 2, desktopMcp: { enabled: false } }));
  const config = await app.readConfig(), slots = [], waits = [], threads = [], over = new AbortController();
  const thread = async name => { const cwd = path.join(root, name); fs.mkdirSync(cwd, { recursive: true }); const one = { id: (await app.createSession({ title: name, cwd })).id, cwd }; threads.push(one); return one; };
  const start = (one, state = {}) => { app.StewardHooks.acquireTurnSlot({ sessionId: one.id, cwd: one.cwd, title: 't', config, signal: over.signal, onEvent: row => waits.push(row) }).then(slot => { state.slot = slot; slots.push(slot); }); return state; };
  const asks = one => app.registerUserQuestion(one.id, 'q_' + one.id, [{ id: 'a', question: 'Which one?', options: [{ id: 'x', label: 'x' }] }], () => {}, 0);
  try {
    const [a, b, c, d] = [await thread('a'), await thread('b'), await thread('c'), await thread('d')];
    const first = start(a), second = start(b); assert.ok(await until(() => first.slot && second.slot), 'two run');
    const third = start(c); assert.ok(await until(() => waits.at(-1)?.resources[0] === 'steward:slot') && !third.slot, 'the third waits for a place');
    void asks(a); assert.ok(await until(() => third.slot?.granted, 3000), 'the first one asks something: the third goes to work at once');
    const inFolder = start({ id: d.id, cwd: a.cwd });
    assert.ok(await until(() => /^cwd-write:/.test(waits.at(-1).resources[0])) && !inFolder.slot, 'the folder of the one that asks stays its own');
  } finally { over.abort(); for (const one of threads) app.clearPendingQuestions(one.id, 'the test is over'); for (const slot of slots) slot.release?.(); }
});
