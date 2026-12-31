'use strict';
// 165 point 65: a thread that waits for an answer of the person works on nothing. It keeps its folder, but not one of the places for threads that
// run at the same time: five open questions in the night stopped every other thread.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-arbiter-waiting-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['StewardHooks', 'requestUserQuestion', 'pendingQuestions', 'requestNativePermission', 'pendingPermissions', 'requestPlanApproval', 'pendingPlans', 'clearPendingQuestions', 'createSession', 'readConfig'], { withEval: true });
const until = async (look, ms = 15000) => { for (const end = Date.now() + ms; !look() && Date.now() < end;) await new Promise(done => setTimeout(done, 20)); return look(); };

test('65: threads that wait for an answer leave their places to others, but not their folders', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, stewardEnabledV1: true, stewardMaxParallelThreads: 2, desktopMcp: { enabled: false } }));
  const config = await app.readConfig(), slots = [], waits = [], threads = [], over = new AbortController();
  const thread = async name => { const cwd = path.join(root, name); fs.mkdirSync(cwd, { recursive: true }); const one = { id: (await app.createSession({ title: name, cwd })).id, cwd }; threads.push(one); return one; };
  const start = (one, state = {}) => { app.StewardHooks.acquireTurnSlot({ sessionId: one.id, cwd: one.cwd, title: 't', config, signal: over.signal, onEvent: row => waits.push(row) }).then(slot => { state.slot = slot; slots.push(slot); }); return state; };
  const asks = one => app.requestUserQuestion(one.id, 'q_' + one.id, [{ id: 'a', question: 'Which one?', options: [{ id: 'x', label: 'x' }] }], () => {}, 0);
  try {
    const [a, b, c, d] = [await thread('a'), await thread('b'), await thread('c'), await thread('d')];
    const first = start(a), second = start(b); assert.ok(await until(() => first.slot && second.slot), 'two run');
    const third = start(c); assert.ok(await until(() => waits.at(-1)?.resources[0] === 'steward:slot') && !third.slot, 'the third waits for a place');
    let resumed = false;
    const answer = asks(a).then(result => { resumed = true; return result; }); assert.ok(await until(() => third.slot?.granted, 3000), 'the first one asks something: the third goes to work at once');
    const inFolder = start({ id: d.id, cwd: a.cwd });
    assert.ok(await until(() => /^cwd-write:/.test(waits.at(-1).resources[0])) && !inFolder.slot, 'the folder of the one that asks stays its own');
    const question = [...app.pendingQuestions.values()].find(row => row.sessionId === a.id);
    assert.equal(question.deliver({ ok: true, content: 'x' }), true);
    assert.equal(app.pendingQuestions.size, 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resumed, false, 'the answer is accepted while both places are taken');
    third.slot.release();
    assert.ok(await until(() => resumed)); assert.equal((await answer).content, 'x');
    assert.ok(!inFolder.slot, 'resuming keeps the same folder lock');
  } finally { over.abort(); for (const one of threads) app.clearPendingQuestions(one.id, 'the test is over'); for (const slot of slots) slot.release?.(); }
});

// The check may be slow (it read the usage records while there was a limit on money): who asks in the same moment must not all find the folder free.
test('four turns for one folder in the same moment run one after the other, also when the check takes time', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, stewardEnabledV1: true, stewardMaxParallelThreads: 8, desktopMcp: { enabled: false } }));
  const config = await app.readConfig(), cwd = path.join(root, 'same'), stop = new AbortController(), given = [], real = app.__eval('stewardArbiterBlocked'); fs.mkdirSync(cwd);
  const use = app.__eval('check => { stewardArbiterBlocked = check; }');
  use(async (...args) => { const found = await real(...args); await new Promise(go => setTimeout(go, 40)); return found; });
  try {
    for (const id of ['sess_same_1', 'sess_same_2', 'sess_same_3', 'sess_same_4']) app.StewardHooks.acquireTurnSlot({ sessionId: id, title: id, cwd, config, signal: stop.signal, onEvent() {} }).then(slot => given.push(slot));
    for (let turn = 1; turn <= 4; turn++) {
      assert.ok(await until(() => given.length >= turn), 'turn ' + turn);
      await new Promise(go => setTimeout(go, 400)); assert.equal(given.length, turn, 'nobody else was let in');
      given[turn - 1].release();
    }
  } finally { use(real); stop.abort(); for (const slot of given) slot.release?.(); }
});

test('one place is shared across permission and plan decisions', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, stewardEnabledV1: true, stewardMaxParallelThreads: 1, desktopMcp: { enabled: false } }));
  const config = await app.readConfig(), stop = new AbortController();
  const start = async name => {
    const cwd = path.join(root, name); fs.mkdirSync(cwd);
    const session = await app.createSession({ title: name, cwd });
    const slot = await app.StewardHooks.acquireTurnSlot({ sessionId: session.id, cwd, config, signal: stop.signal });
    return { ...slot, id: session.id };
  };
  const a = await start('plan');
  try {
    for (const [name, wait, table, result] of [
      ['permission', () => app.requestNativePermission(a.id, 'file_write', {}, () => {}, 30000, 'edit'), app.pendingPermissions, { behavior: 'allow' }],
      ['approval', () => app.requestPlanApproval(a.id, 'plan', () => {}, 30000), app.pendingPlans, { decision: 'approve' }],
    ]) {
      let resumed = false, b;
      const waiting = wait().then(value => { resumed = true; return value; });
      try {
        void start(name).then(slot => { b = slot; });
        assert.ok(await until(() => b?.granted, 3000));
        const [id, entry] = [...table].find(([, row]) => row.sessionId === a.id);
        clearTimeout(entry.timer); table.delete(id); entry.resolve(result);
        await new Promise(resolve => setImmediate(resolve)); assert.equal(resumed, false);
        b.release(); assert.ok(await until(() => resumed, 3000)); assert.deepEqual(await waiting, result);
      } finally { b?.release(); }
    }
  } finally { stop.abort(); a.release(); }
});
