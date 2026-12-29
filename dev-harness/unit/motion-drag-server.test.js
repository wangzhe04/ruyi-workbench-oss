'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { functionBlock, bracedBlock } = require('../lib/source-slice');
const src = file => readFileSync(resolve(__dirname, '../../ruyi-workbench/app/src', file), 'utf8');
const key = 'c'.repeat(32), drags = [{ part: 'hips', frame: 5, reach: 15, position: [0,1,0] }];
const tick = () => new Promise(resolve => setImmediate(resolve));
const done = { ok: true, rlink: { run: 'made', artifacts: [{ role: 'master', type: 'motion.clip', path: 'new', ref: 'new', sha256: 'made' }] } };
function server(call = async () => done) {
  const source = src('13cb-motion-drag.js');
  const state = { ended: 0, calls: [], hooks: {}, reads: 0 };
  const now = { session: { id: 't' }, ctx: {}, config: {}, stamp: 'stamp' };
  const disk = new Map();
  const deps = { readJsonBody: async req => req, safeSessionId: id => id, send: (_, reply) => reply, json: value => value,
    WorkDataMaintenanceHooks: state.hooks, DurableJsonStore: { create: ({ file, defaultValue, validate }) => {
      const check = value => { assert.equal(value.schema, 1); assert.ok(validate(value)); return structuredClone(value); };
      return { read: async () => { const row = check(disk.get(file) || defaultValue); await state.reading; return row; }, write: async data => disk.set(file, check(data)) };
    } },
    RuyiHyperLinkModules: { builtin: () => ({ keyed: () => 'a'.repeat(32) }) }, HyperLinkPage: { standing: async () => now }, enabledToolboxComponents: () => [{ id: 'kimodo' }],
    RuyiHyperLink: { entryFor: () => state.limited ? null : { _toolbox: 'kimodo' }, masterOf: async () => {
      state.reads++;
      await state.wait;
      return state.stale ? null : { a: { path: 'src', sha256: 'orig', fps: 30 }, entry: { _toolbox: 'kimodo' }, row: { artifacts: [] } };
    }, call: (_, tool, args) => { state.calls.push([tool.toolName, args]); return call(tool.toolName, args); } },
    path: require('node:path'), fsp: { lstat: async () => ({ isFile: () => true }) }, mcpEntryFingerprint: () => state.engine || 'engine',
    nativeToolGate: () => state.blocked ? 'block' : 'allow', resolvePermissionMode() {}, mcpToolAllowed: () => true, getBridgedClient: async () => ({}),
    HyperLinkReceipts: { project: async () => 'ledger', short: s => require('node:crypto').createHash('sha256').update(s).digest('hex').slice(0,32) },
    runKeyedChain: Function(functionBlock(src('00-boot.js'), 'runKeyedChain') + '\nreturn runKeyedChain;')(), crypto: require('node:crypto') };
  const api = Function(...Object.keys(deps), source.replace('return Object.freeze({ actions:', 'return Object.freeze({ visits, versions, actions:') + '\nreturn MotionDrag;')(...Object.values(deps));
  const visit = (i = 0) => {
    const drag = String(i).padStart(32,'0');
    const v = { drag, thread: 't', engine: 'engine', ref: 'ref' + i, sha256: 'orig', keeping: 0, users: 1, looked: Date.now(),
      helper: { end() { state.ended++; }, ask: async () => ({ ok: true, keyframe: { base: {}, poses: [] }, compose: state.two && { targets: [] } }) } };
    api.visits.set(drag, v);
    return v;
  };
  const v = visit();
  return Object.assign(state, { api, visit, v, route: deps.RuyiHyperLink.drag, send: (action, extra) => api.answer('t', { action, drag: v.drag, drags, key, ...extra }) });
}

test('an earlier request whose body is still arriving rules out a definite none', async () => {
  const s = server(), body = Promise.withResolvers(), base = { sessionId: 't', drag: s.v.drag, key, drags };
  const work = s.route(body.promise);
  const status = await s.route({ ...base, action: 'kept' });
  body.resolve({ ...base, action: 'keep' });
  assert.equal((await work).ref, 'new');
  assert.equal(status.state, 'pending');
  assert.equal((await s.route({ ...base, action: 'kept', key: 'e'.repeat(32) })).none, true);
});

test('a slow empty inquiry cannot swallow a concurrent Keep or report none while it runs', async () => {
  const s = server(), read = Promise.withResolvers(), save = Promise.withResolvers();
  s.reading = read.promise;
  const inquiry = s.send('kept');
  await tick();
  s.wait = save.promise;
  const work = s.send('keep');
  read.resolve();
  await tick();
  save.resolve();
  assert.equal((await work).ref, 'new');
  assert.equal((await inquiry).ref, 'new');
  assert.equal(s.calls.filter(([name]) => name === 'motion_keyframe').length, 1);
});

test('recovery after a restart uses job ids without reading or planning the old source', async () => {
  const s = server();
  s.two = true;
  await s.send('keep');
  s.api.versions.clear();
  s.stale = true;
  s.v.helper.ask = () => { throw Error('no plan'); };
  const result = await s.send('kept');
  assert.equal(result.ref, 'new', JSON.stringify(result));
  assert.equal(result.steps, 2);
  assert.equal(s.reads, 1);
  assert.equal(s.calls.at(-1)[0], 'kimodo_status');
  assert.equal((await s.send('keep', { key: 'd'.repeat(32) })).code, 'rlink.stale');
  await s.send('close');
  s.api.versions.clear();
  assert.equal((await s.send('kept', { drags: undefined })).ref, 'new');
});

test('a saved result still requires current edit rights, thread access and the same engine', async () => {
  const s = server();
  await s.send('keep');
  s.blocked = true;
  assert.equal((await s.send('kept')).code, 'rlink.drag_look');
  s.blocked = false; s.limited = true;
  assert.equal((await s.send('kept', { drags: undefined })).code, 'rlink.limited');
  s.limited = false; s.engine = 'other';
  assert.equal((await s.send('kept')).code, 'rlink.stale');
  assert.equal(s.calls.length, 1);
});

test('maintenance releases idle visits immediately and lets an admitted Keep finish', async () => {
  const s = server(), wait = Promise.withResolvers();
  s.visit(1);
  s.wait = wait.promise;
  const work = s.send('keep');
  const pause = bracedBlock(src('13ag-work-data-maintenance.js'), '  pause()');
  Function('WorkDataMaintenanceHooks', `
    const schedulerRuntime={}, stewardRuntime={wakeTimers:[]}, SessionFullTextHooks={}, pretenderIndexRuntime={}, agentWakeTimers=new Map();
    function stewardClearWake() {}
    ({${pause}}).pause();
  `)(s.hooks);
  assert.equal(s.ended, 1);
  wait.resolve();
  assert.equal((await work).ref, 'new');
  assert.equal(s.ended, 2);
});

test('infrastructure shutdown ends idle helpers before waiting for child close', async () => {
  const s = server();
  await Function('WorkDataMaintenanceHooks', 'check', `
    let workDataInfrastructurePhase='paused', workDataInfrastructureTicket={}, workDataInfrastructureFailureSet=false;
    const PrivacyLocalDriveProbe={stopSync(){}}, ToolboxHooks={stopAll(){}}, workDataChildClosures={get size(){ check(); return 0; }};
    function killAllMcpClients() {} function killAllShellSessions() {} function workDataInfrastructureFailure() {}
    ${functionBlock(src('13ag-work-data-maintenance.js'), 'workDataCloseInfrastructure')}
    return workDataCloseInfrastructure(workDataInfrastructureTicket);
  `)(s.hooks, () => assert.equal(s.ended, 1));
});

test('maintenance releases all opens queued behind reserved helpers', async () => {
  const s = server(), other = s.visit(1);
  s.v.keeping = other.keeping = 1;
  const replies = [];
  for (let i = 0; i < 3; i++) s.send('open', { ref: 'next' + i, sha256: 'orig' }).then(r => replies.push(r.code));
  await tick();
  s.hooks.accepting = () => false;
  s.api.endAll();
  await tick();
  assert.deepEqual(replies, Array(3).fill('rlink.drag_gone'));
});

test('M4 Close during source lookup waits for Keep, including refused saves', async () => {
  for (const stale of [false,true]) {
    const s = server(), wait = Promise.withResolvers();
    s.wait = wait.promise; s.stale = stale;
    const work = s.send('keep'), status = s.send('kept');
    await s.send('close');
    assert.equal(s.ended, 0, 'Close ended the reserved helper');
    wait.resolve();
    const result = await work;
    assert.deepEqual(await status, result);
    assert.equal(stale ? result.code : result.ref, stale ? 'rlink.stale' : 'new');
    assert.equal(s.ended, 1);
  }
});

test('M5 pending and unknown jobs resume by status only after losing memory', async () => {
  for (const pending of [true, false]) {
    let ready = false;
    const s = server(async () => ready ? done : { pending, state: pending ? 'running' : 'unknown', rlink: { jobId: 'a'.repeat(32) } });
    const r = await s.send('keep');
    assert.equal(r.state, pending ? 'pending' : 'unknown', JSON.stringify(r));
    s.api.versions.clear();
    ready = true;
    assert.equal((await s.send('kept')).ref, 'new');
    assert.equal(s.calls.at(-1)[0], 'kimodo_status');
    assert.equal(s.calls.filter(([n]) => n !== 'kimodo_status').length, 1);
  }
});

test('M5 a failed second step gets a fresh attempt without resubmitting hips', async () => {
  let fail = true;
  const s = server(async name => name === 'motion_compose' && fail ? { state: 'failed' } : done);
  s.two = true;
  assert.equal((await s.send('keep')).code, 'rlink.drag_half');
  s.api.versions.clear();
  assert.equal((await s.send('kept')).code, 'rlink.drag_half');
  fail = false;
  assert.equal((await s.send('keep')).ref, 'new');
  assert.equal(s.calls.filter(([n]) => n === 'motion_keyframe').length, 1);
  assert.equal(new Set(s.calls.filter(([n]) => n === 'motion_compose').map(([,a]) => a.idempotencyKey)).size, 2);
});

test('S4 final check waits for current source and permission even just after open', async () => {
  const s = server(), wait = Promise.withResolvers();
  s.wait = wait.promise;
  let resolved = false;
  const check = s.send('check').then(r => { resolved = true; return r; });
  await tick();
  assert.equal(resolved, false, 'check passed before validation');
  s.stale = true; wait.resolve();
  assert.equal((await check).code, 'rlink.stale');
});

test('S7 a third helper waits until a protected slot opens', async () => {
  const s = server(), second = s.visit(1);
  s.v.keeping = second.keeping = 1;
  let starts = 0;
  s.api.setHost({ start() { starts++; throw Error('test stop'); } });
  const opening = s.send('open', { ref: 'different', sha256: 'new' });
  await tick();
  assert.equal(starts, 0, 'started a third helper');
  second.keeping = 0;
  await s.send('close', { drag: second.drag });
  await opening;
  assert.equal(starts, 1);
});

test('M5 a different list cannot obtain success under a cached key', async () => {
  const s = server();
  assert.equal((await s.send('keep')).ref, 'new');
  const other = await s.send('keep', { drags: [{ ...drags[0], reach: 16 }] });
  assert.equal(other.code, 'rlink.drag_list');
});

test('M5 a status query by key can settle a lost submission response', async () => {
  const s = server(async name => {
    if (name === 'kimodo_status') return done;
    throw Error('lost');
  });
  assert.equal((await s.send('keep')).state, 'unknown');
  assert.equal((await s.send('kept', { drags: undefined })).ref, 'new');
  assert.deepEqual(s.calls.map(([name]) => name), ['motion_keyframe','kimodo_status']);
});
