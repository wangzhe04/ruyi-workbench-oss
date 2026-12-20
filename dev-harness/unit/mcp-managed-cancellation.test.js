'use strict';
// Real generated ManagedMcp.runTurn/prepare/postflight and MCP client methods.
// Only the byte transport is in memory. No client.start(), subprocess, listener,
// remote request or native helper runs; the existing real kill() sees pid=null.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-managed-cancel-'));
const data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
  configSchema: 14, privacyModeV1: 'off', privacyTechnicalV1: false, privacyRulesV1: [],
  privacyPolicyRecoveryRequiredV1: false, credentialEncryptionV1: false, workDataEncryptionV1: false,
  providers: [], externalMcpServers: [], includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false,
  autoImportKimiCodeMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false },
  schedulerEnabledV1: false, stewardEnabledV1: false,
}));
const app = require('../lib/server-internals').loadServerInternals([
  'ManagedMcp', 'McpStdioClient', 'McpHttpClient', 'mutateConfig', 'readConfig', 'flushWorkbenchLogs',
  'mcpClients', 'mcpClientFingerprints', 'mcpClientGen', 'mcpEntryFingerprint', 'resolveExternalMcpServers',
]);
const secretResult = 'RESULT_MUST_REMAIN_WITHHELD';
let serial = 0;

async function setup(t, { http = false, onCall, cleanupError } = {}) {
  const id = 'managed-cancel-' + (++serial);
  const configured = http
    ? { id, enabled: true, transport: 'http', url: 'http://127.0.0.1:9/mcp' }
    : { id, enabled: true, command: process.execPath, args: ['synthetic-transport-never-spawned.cjs'] };
  await app.mutateConfig(config => Object.assign(config, {
    privacyModeV1: 'off', privacyTechnicalV1: false, privacyRulesV1: [], privacyPolicyRecoveryRequiredV1: false,
    credentialEncryptionV1: false, workDataEncryptionV1: false, providers: [],
    externalMcpServers: [configured], includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false,
    autoImportKimiCodeMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false },
    stewardEnabledV1: false, schedulerEnabledV1: false,
  }));
  const config = await app.readConfig();
  assert.equal(config.privacyModeV1, 'off');
  assert.equal(config.credentialEncryptionV1, false);
  assert.equal(config.workDataEncryptionV1, false);
  assert.equal(config.privacyPolicyRecoveryRequiredV1, false);
  const entry = app.resolveExternalMcpServers(config).find(row => row.id === id);
  assert.ok(entry, 'actual normalized committed entry exists');
  const client = http ? new app.McpHttpClient(entry) : new app.McpStdioClient(entry);
  const abort = new AbortController(), writes = [];
  const observed = { killCalls: 0, endCalls: 0 };
  const ordinaryKill = client.kill;
  client.kill = function (...args) {
    observed.killCalls++;
    if (cleanupError) throw cleanupError;
    return Reflect.apply(ordinaryKill, this, args);
  };
  const invalidate = () => app.mcpClientGen.set(id, app.mcpClientGen.get(id) + 1);
  if (!http) {
    client.child = { stdin: { writable: true,
      write(bytes) {
        const message = JSON.parse(String(bytes)); writes.push(message);
        if (message.method === 'tools/call') onCall?.({ client, message, abort, invalidate });
        return true;
      },
      end() { observed.endCalls++; },
    } };
    // The production kill method updates dead/pending/child as usual; no PID
    // exists in this in-memory transport, so it cannot launch an OS killer.
    assert.equal(client.pid, null);
  } else {
    client._request = async function (method, url, message, timeout, headers, options = {}) {
      writes.push(message);
      if (message.method !== 'tools/call') return { status: 202, headers: {}, body: Buffer.alloc(0) };
      options.managedAssert?.();
      options.managedSent?.();
      abort.abort();
      return { error: 'synthetic transport abort', why: 'abort' };
    };
  }
  app.mcpClients.set(id, client);
  app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
  app.mcpClientGen.set(id, 0);
  t.after(() => {
    app.mcpClients.delete(id); app.mcpClientFingerprints.delete(id); app.mcpClientGen.delete(id);
  });
  const run = work => app.ManagedMcp.runTurn({ sessionId: 'sess_managed_cancel_' + serial }, work);
  return { client, abort, writes, observed, run };
}

function assertWithheld(result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  assert.equal(result.operationMayHaveExecuted, true);
  assert.equal(result.resultUnavailable, true);
  assert.equal(JSON.stringify(result).includes(secretResult), false);
}
function assertOneSentCall(fixture, reason) {
  const requests = fixture.writes.filter(row => row.method === 'tools/call');
  const cancellations = fixture.writes.filter(row => row.method === 'notifications/cancelled');
  assert.equal(requests.length, 1, 'no retry or replay');
  assert.equal(cancellations.length, 1);
  assert.equal(cancellations[0].params.requestId, requests[0].id);
  assert.equal(cancellations[0].params.reason, reason);
  assert.equal(fixture.client._pending.size, 0);
}

test('sent managed stdio abort cleans the original client exactly once while retaining privacy withholding', async t => {
  const f = await setup(t, { onCall: ({ abort }) => queueMicrotask(() => abort.abort()) });
  const result = await f.run(() => f.client.callTool('slow_task', { ms: 30000 }, 10000, { signal: f.abort.signal }));
  assertWithheld(result, 'privacy.mcp_cancelled');
  assertOneSentCall(f, 'user_steer');
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.observed.endCalls, 1);
  assert.equal(f.client.dead, true);
  assert.equal(f.client.child, null);
});

test('sent managed stdio timeout still cleans exactly once if recipient postflight also changed', async t => {
  const f = await setup(t, { onCall: ({ invalidate }) => invalidate() });
  const result = await f.run(() => f.client.callTool('slow_task', { ms: 30000 }, 1000));
  assertWithheld(result, 'privacy.mcp_recipient_changed');
  assertOneSentCall(f, 'timeout');
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.observed.endCalls, 1);
  assert.equal(f.client.dead, true);
});

test('cleanup failure remains secondary to the same primary postflight privacy error', async t => {
  const cleanupError = Error('synthetic cleanup failed');
  const f = await setup(t, { cleanupError, onCall: ({ abort }) => queueMicrotask(() => abort.abort()) });
  await f.run(async () => {
    await assert.rejects(f.client._rpc('tools/call', { name: 'slow_task', arguments: { ms: 30000 } }, 10000, { signal: f.abort.signal }), error => {
      assert.equal(error.code, 'privacy.mcp_cancelled');
      assert.equal(error.mcpOperationMayHaveExecuted, true);
      assert.equal(error.mcpCleanupError, cleanupError);
      assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'mcpCleanupError'), false);
      return true;
    });
  });
  assertOneSentCall(f, 'user_steer');
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.observed.endCalls, 0);
});

test('actual callTool unavailable JSON never exposes a failed cleanup secret', async t => {
  const marker = 'CLEANUP_SECRET_MUST_NOT_ESCAPE';
  const f = await setup(t, { cleanupError: Error(marker), onCall: ({ abort }) => queueMicrotask(() => abort.abort()) });
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000, { signal: f.abort.signal }));
  assertWithheld(result, 'privacy.mcp_cancelled');
  assert.equal(JSON.stringify(result).includes(marker), false);
  assert.equal(Object.hasOwn(result, 'mcpCleanupError'), false);
  assertOneSentCall(f, 'user_steer');
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.client.dead, false, 'cleanup failure is never reported as successful cleanup');
});

test('pre-dispatch aborted scope sends nothing and does not kill a healthy stdio client', async t => {
  const f = await setup(t);
  f.abort.abort();
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000, { signal: f.abort.signal }));
  assert.equal(result.code, 'privacy.mcp_cancelled');
  assert.equal(result.operationMayHaveExecuted, false);
  assert.equal(f.writes.length, 0);
  assert.equal(f.observed.killCalls, 0);
  assert.equal(f.client.dead, false);
});

test('successful transport with changed recipient withholds its result without transport-cancel cleanup', async t => {
  const f = await setup(t, { onCall: ({ client, message, invalidate }) => {
    invalidate();
    client._onLine(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: secretResult }] } }));
  } });
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000));
  assertWithheld(result, 'privacy.mcp_recipient_changed');
  assert.equal(f.writes.filter(row => row.method === 'tools/call').length, 1);
  assert.equal(f.writes.filter(row => row.method === 'notifications/cancelled').length, 0);
  assert.equal(f.observed.killCalls, 0);
  assert.equal(f.client.dead, false);
});

test('server-authored timeout words and flags do not authorize killing a healthy managed stdio client', async t => {
  const f = await setup(t, { onCall: ({ client, message }) => {
    client._onLine(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32000,
      message: 'upstream API timed out after 30s', mcpTimeout: true, mcpAborted: true } }));
  } });
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000));
  assert.deepEqual(result, { ok: false, error: 'upstream API timed out after 30s' });
  assert.equal(f.writes.filter(row => row.method === 'tools/call').length, 1);
  assert.equal(f.observed.killCalls, 0);
  assert.equal(f.client.dead, false);
});

test('unmanaged stdio abort retains the existing exactly-once cancellation cleanup', async t => {
  const f = await setup(t, { onCall: ({ abort }) => queueMicrotask(() => abort.abort()) });
  const result = await f.client.callTool('slow_task', {}, 10000, { signal: f.abort.signal });
  assert.equal(result.steerInterrupted, true);
  assertOneSentCall(f, 'user_steer');
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.client.dead, true);
});

const answer = (client, id, text) => client._onLine(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } }));

test('a setting written for another session does not cost this call its result', async t => {
  let wrote;
  const f = await setup(t, { onCall: ({ client, message }) => {
    wrote = app.mutateConfig(config => { config.lastUsedEngineRoute = { engine: 'openai', providerId: 'other', model: 'other-' + message.id }; })
      .then(() => answer(client, message.id, 'kept'));
  } });
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000));
  await wrote;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(JSON.stringify(result).includes('kept'));
  assert.equal(f.observed.killCalls, 0);
});

test('a changed connector entry still withholds the result', async t => {
  const f = await setup(t, { onCall: ({ client, message }) => {
    void app.mutateConfig(config => { config.externalMcpServers[0].args = ['another-program.cjs']; }).then(() => answer(client, message.id, secretResult));
  } });
  assertWithheld(await f.run(() => f.client.callTool('slow_task', {}, 10000)), 'privacy.mcp_recipient_changed');
});

test('stopping one session leaves the call of another session on the shared process alone', async t => {
  const f = await setup(t);
  const stopped = f.run(() => f.client.callTool('first', {}, 10000, { signal: f.abort.signal }));
  const other = f.run(() => f.client.callTool('second', {}, 10000));
  while (f.client._pending.size < 2) await new Promise(resolve => setImmediate(resolve));
  f.abort.abort();
  assertWithheld(await stopped, 'privacy.mcp_cancelled');
  assert.equal(f.observed.killCalls, 0);
  assert.equal(f.writes.filter(row => row.method === 'notifications/cancelled').length, 1);
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept');
  assert.ok(JSON.stringify(await other).includes('kept'));
  // Nobody else waits and the stopped call never answered, so nothing may go on running.
  assert.equal(f.observed.killCalls, 1);
  assert.equal(f.client.dead, true);
});

test('a stopped call that answered needs no kill, and a silent server is ended at once', async t => {
  const f = await setup(t);
  const stopped = f.client.callTool('first', {}, 10000, { signal: f.abort.signal });
  const other = f.client.callTool('second', {}, 10000);
  f.abort.abort();
  const said = await stopped;
  assert.equal(said.steerInterrupted, true);
  assert.match(said.error, /别的会话在用/);
  answer(f.client, f.writes.find(row => row.params?.name === 'first').id, 'late');
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept');
  assert.equal((await other).ok, true);
  assert.equal(f.observed.killCalls, 0);
  await new Promise(resolve => setTimeout(resolve, 5));
  // The server may do one thing at a time. A later call that times out behind an earlier one says nothing about it.
  const first = f.client.callTool('third', {}, 2000), behind = await f.client.callTool('fourth', {}, 1000);
  assert.match(behind.error, /别的会话在用/);
  assert.equal(f.observed.killCalls, 0);
  const later = f.client.callTool('fifth', {}, 60000), hung = await first;
  assert.match(hung.error, /桥接进程树已终止/);
  assert.equal(f.observed.killCalls, 1);
  assert.equal((await later).ok, false);
});

test('a call that times out beside a younger one ends the process only if a ping stays unanswered', async t => {
  const f = await setup(t), slow = f.client.callTool('first', {}, 1000);
  await new Promise(resolve => setTimeout(resolve, 500));
  const young = f.client.callTool('second', {}, 60000);
  while (!f.writes.some(row => row.method === 'ping')) await new Promise(resolve => setTimeout(resolve, 20));
  f.client._onLine(JSON.stringify({ jsonrpc: '2.0', id: f.writes.find(row => row.method === 'ping').id, result: {} }));
  assert.match((await slow).error, /别的会话在用/);
  assert.equal(f.observed.killCalls, 0);
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept');
  assert.equal((await young).ok, true);
  assert.equal(f.observed.killCalls, 1);
});

test('a call aborted before it was written leaves nothing to end', async t => {
  const f = await setup(t), other = f.client.callTool('second', {}, 10000);
  f.abort.abort();
  await f.client.callTool('first', {}, 10000, { signal: f.abort.signal });
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept');
  assert.equal((await other).ok, true);
  assert.equal(f.observed.killCalls, 0);
});

test('stopping one session does not reset the remote connection that another session uses', async t => {
  const f = await setup(t, { http: true });
  let finish;
  f.client._request = async (method, url, message) => {
    if (message.method !== 'tools/call') return { status: 202, headers: {}, body: Buffer.alloc(0) };
    if (message.params.name === 'first') return { error: 'synthetic transport abort', why: 'abort' };
    await new Promise(resolve => { finish = resolve; });
    return { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: 'kept' }] } })) };
  };
  const other = f.client.callTool('second', {}, 10000);
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  const stopped = await f.client.callTool('first', {}, 10000);
  assert.equal(stopped.steerInterrupted, true, JSON.stringify(stopped));
  assert.equal(f.observed.killCalls, 0);
  finish();
  assert.ok(JSON.stringify(await other).includes('kept'));
});

test('managed HTTP postflight cancellation remains withheld without the new stdio process cleanup', async t => {
  const f = await setup(t, { http: true });
  const result = await f.run(() => f.client.callTool('slow_task', {}, 10000, { signal: f.abort.signal }));
  assertWithheld(result, 'privacy.mcp_cancelled');
  assertOneSentCall(f, 'user_steer');
  assert.equal(f.observed.killCalls, 0);
  assert.equal(f.client.dead, false);
});

after(async () => {
  await app.flushWorkbenchLogs();
  assert.equal(path.dirname(root), temp);
  assert.ok(path.basename(root).startsWith('ruyi-managed-cancel-'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('a stopped call that never ends lets the calls beside it finish; new ones are told to come back', async t => {
  const f = await setup(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stopped = f.client.callTool('first', {}, 3600000, { signal: f.abort.signal }), other = f.client.callTool('second', {}, 3600000);
  f.abort.abort(); await stopped;
  t.mock.timers.tick(600001);
  assert.equal(f.client.dead, false, 'the call of the other session goes on');
  const late = await f.client.callTool('third', {}, 10000);
  assert.deepEqual([late.ok, late.code, late.retryable, f.writes.some(row => row.params?.name === 'third')], [false, 'mcp_restarting', true, false]);
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept');
  assert.equal((await other).ok, true); assert.equal(f.client.dead, true);
});

test('once the stopped call has answered, nothing of it lingers to end a later one early', async t => {
  const f = await setup(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stopped = f.client.callTool('first', {}, 3600000, { signal: f.abort.signal }), other = f.client.callTool('second', {}, 3600000);
  f.abort.abort(); await stopped; t.mock.timers.tick(595000);
  answer(f.client, f.writes.find(row => row.params?.name === 'first').id, 'late');
  assert.deepEqual([f.client._retiring, f.client._retireLimit], [false, null]);
  t.mock.timers.tick(10000); assert.equal(f.client.dead, false);
  answer(f.client, f.writes.find(row => row.params?.name === 'second').id, 'kept'); assert.equal((await other).ok, true); assert.equal(f.client.dead, false);
});
