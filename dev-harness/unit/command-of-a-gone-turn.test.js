'use strict';
// 165 point 46: a command in the background belongs to the turn that started it. The thread is deleted or the turn is taken back with its files:
// the command ends as well. It went on writing for up to a day, and after a deletion nothing in Ruyi could stop it.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-gone-turn-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'shellStart', 'shellSessions', 'rewindSession', 'deleteSession', 'killAllShellSessions']);
const sleep = ms => new Promise(done => setTimeout(done, ms)), until = async look => { for (const end = Date.now() + 30000; !look() && Date.now() < end;) await sleep(50); return look(); };
const size = file => { try { return fs.statSync(file).size; } catch { return 0; } };
// Writes a dot into its own file ten times a second, for a minute.
async function writer(session, turnSeq, name) {
  const file = path.join(root, name + '.txt'), started = await app.shellStart({ command: `1..600 | ForEach-Object { Add-Content -LiteralPath '${file}' -Value '.'; Start-Sleep -Milliseconds 100 }`, cwd: root }, {}, { sessionId: session.id, session: { ...session, turnSeq }, turnSeq, mainTurn: true });
  assert.equal(started.ok, true, JSON.stringify(started)); assert.ok(await until(() => size(file) > 0), 'it writes'); return file;
}
const stands = async file => { const before = size(file); await sleep(700); return size(file) === before; };

test('46: the command ends with its turn and with its thread, and not before', { skip: process.platform !== 'win32' }, async () => {
  try {
    const session = await app.createSession({ title: 't', cwd: root });
    Object.assign(session, { turnSeq: 2, messages: [1, 2].flatMap(n => [{ role: 'user', content: 'q' + n, turnSeq: n }, { role: 'assistant', content: 'a' + n, turnSeq: n }]) }); await app.saveSession(session);
    const first = await writer(session, 1, 'first'), second = await writer(session, 2, 'second');
    assert.equal((await app.rewindSession(session.id, 2, true)).ok, true);
    assert.ok(await stands(second), 'the turn is taken back, its command writes no more'); assert.equal(await stands(first), false, 'the one of an earlier turn goes on');
    assert.ok(!(await app.loadSession(session.id)).messages.some(m => m.backgroundJobId), 'and nothing about it comes back into the thread');
    await app.deleteSession(session.id); assert.ok(await stands(first), 'the thread is deleted, nothing of it writes any more');
    assert.equal([...app.shellSessions.values()].filter(row => row.running).length, 0);
  } finally { app.killAllShellSessions(); }
});

test('125: a later turn is taken back: the result of a command that an earlier turn had started stays', { skip: process.platform !== 'win32' }, async () => {
  try {
    const session = await app.createSession({ title: 't', cwd: root });
    Object.assign(session, { turnSeq: 2, messages: [1, 2].flatMap(n => [{ role: 'user', content: 'q' + n, turnSeq: n }, { role: 'assistant', content: 'a' + n, turnSeq: n }]) }); await app.saveSession(session);
    for (const turnSeq of [1, 2]) assert.equal((await app.shellStart({ command: `Write-Output 'build of ${turnSeq} broken'; exit 3`, cwd: root }, {}, { sessionId: session.id, session, turnSeq })).ok, true);
    let told = []; const look = async () => { told = (await app.loadSession(session.id)).messages.filter(m => m.backgroundJobId).map(m => m.content); return told.length; };
    for (let i = 0; i < 300 && await look() < 2; i++) await sleep(50);
    assert.equal(told.length, 2); await app.saveSession(await app.loadSession(session.id));
    assert.equal((await app.rewindSession(session.id, 2, false)).ok, true);
    await look(); assert.equal(told.length, 1); assert.match(told[0], /build of 1 broken/);
  } finally { app.killAllShellSessions(); }
});
