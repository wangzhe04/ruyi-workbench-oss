'use strict';
// Hundreds of tests, the MCP child and the command-line entries load server.js without wanting a server. Loading it must not
// start a process, listen, connect, load a native module or leave a timer that keeps the process alive.
// (Until 3.3 this was a case of the browser test of the encryption panel; it has nothing to do with that panel.)
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict');

test('loading server.js starts nothing; its only timer lets the process end; the committed row of a chat is the row of the list', () => {
  const cp = require('node:child_process'), net = require('node:net'), Module = require('node:module');
  const restore = [], blocked = [];
  const deny = (owner, key) => {
    const original = owner[key];
    owner[key] = () => { blocked.push(key); throw Error('loading server.js tried to start something: ' + key); };
    restore.push(() => { owner[key] = original; });
  };
  for (const method of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) deny(cp, method);
  deny(net.Server.prototype, 'listen'); deny(net.Socket.prototype, 'connect');
  deny(Module._extensions, '.node');
  for (const method of ['setTimeout', 'setImmediate']) deny(globalThis, method);
  // The one timer that is meant to be there looks for idle shells once a minute. It is only counted here, never run.
  const intervals = [], originalInterval = globalThis.setInterval;
  globalThis.setInterval = (callback, milliseconds) => {
    assert.equal(typeof callback, 'function'); assert.equal(milliseconds, 60000);
    const timer = { unreferenced: false, unref() { this.unreferenced = true; return this; } };
    intervals.push(timer); return timer;
  };
  restore.push(() => { globalThis.setInterval = originalInterval; });
  const head = { id: 'sess_loaded_not_started', title: 'Synthetic chat', cwd: '',
    createdAt: '2026-10-28T00:00:00.000Z', updatedAt: '2026-10-28T00:00:00.000Z', messages: [] };
  const before = JSON.stringify(head);
  try {
    const product = require('../../ruyi-workbench/app/server.js'), row = product.sessionMeta(head, undefined, { committedOnly: true });
    for (const field of ['id', 'title', 'cwd', 'createdAt', 'updatedAt']) assert.equal(row[field], head[field]);
    assert.equal(row.missionId, head.id); assert.equal(row.messageCount, head.messages.length);
    assert.equal(row.kind, 'quick_ask'); assert.equal(row.permissionMode, null);
    assert.equal(JSON.stringify(head), before, 'making the row leaves the head as it is');
    assert.deepEqual(product.sessionMeta(head), row, 'for a chat at rest both ways give the same row');
    assert.deepEqual(blocked, [], 'an attempt counts even when the program itself caught the refusal');
    assert.equal(intervals.length, 1); assert.equal(intervals[0].unreferenced, true, 'the timer must not keep the process alive');
  } finally { for (const release of restore.reverse()) release(); }
});
