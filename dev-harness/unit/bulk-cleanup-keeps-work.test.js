'use strict';
// "Clean up history" says that the current thread, pinned threads and running threads are kept. The server keeps that
// word itself: a thread is at work not only while an engine child runs, but also while its turn waits in the queue and
// while a crew or a background command goes on after the turn; and the page may have two threads on the screen (the one
// of the workbench and the one in the steward's column).
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-bulk-keeps-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const app = loadServerInternals(['bulkDeleteUnpinnedSessions', 'createSession', 'saveSession', 'listSessions', 'activeAgentRuns', 'activeChildren',
  'recordSessionExecutionOwner', 'turnSettlers', 'EventStreamHooks', 'flushSessionIndex', 'flushWorkbenchLogs']);
after(async () => { await app.flushSessionIndex(); await app.flushWorkbenchLogs(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

const thread = async title => (await app.createSession({ title, cwd: root })).id;
const left = async () => new Set((await app.listSessions()).map(row => row.id));

test('threads that are still at work are kept: a waiting turn, a crew, a background command', async () => {
  const [open, engine, queued, crew, shell, old] = [await thread('open'), await thread('engine'), await thread('queued'), await thread('crew'), await thread('shell'), await thread('old')];
  const shells = app.EventStreamHooks.backgroundShells;
  app.activeChildren.set(engine, { kill() {} });
  app.recordSessionExecutionOwner(queued, { driverRunId: 'waiting', phase: 'queued', promise: Promise.resolve() });
  app.activeAgentRuns.set('run-1', { run: { id: 'run-1', sessionId: crew, status: 'running' }, ctrl: new AbortController() });
  app.EventStreamHooks.backgroundShells = { ...shells, counts: () => ({ [shell]: 1 }) };
  try {
    const result = await app.bulkDeleteUnpinnedSessions({ preserveSessionId: open });
    assert.deepEqual(result.deleted, [old]);
    assert.deepEqual(result.skipped, { pinned: 0, preserved: 1, active: 4, waiting: 0 });
    assert.deepEqual(await left(), new Set([open, engine, queued, crew, shell]));
  } finally {
    app.activeChildren.delete(engine); app.turnSettlers.delete(queued); app.activeAgentRuns.delete('run-1'); app.EventStreamHooks.backgroundShells = shells;
  }
  const later = await app.bulkDeleteUnpinnedSessions({ preserveSessionId: open });
  assert.deepEqual(new Set(later.deleted), new Set([engine, queued, crew, shell]), 'once the work is over they can go');
});

test('several threads can be named to be kept; one id still works, and something that is no id keeps nothing', async () => {
  await app.bulkDeleteUnpinnedSessions();
  const [a, b, c] = [await thread('a'), await thread('b'), await thread('c')];
  assert.deepEqual((await app.bulkDeleteUnpinnedSessions({ preserveSessionId: [a, b, '', null, '../x'] })).deleted, [c]);
  assert.deepEqual((await app.bulkDeleteUnpinnedSessions({ preserveSessionId: a })).deleted, [b]);
  assert.deepEqual((await app.bulkDeleteUnpinnedSessions({ preserveSessionId: '../x' })).deleted, [a]);
});
