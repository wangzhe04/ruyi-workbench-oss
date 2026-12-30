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
const keyed = value => require('node:crypto').createHash('sha256').update('ruyi.hyperlink.v1/motion/' + value).digest('hex').slice(0, 32);
const done = { ok: true, rlink: { run: 'made', artifacts: [{ role: 'master', type: 'motion.clip', path: 'new', ref: 'new', sha256: 'made' }] } };
function server(call = async () => done) {
  const source = src('13cb-motion-drag.js');
  const state = { ended: 0, calls: [], hooks: {}, reads: 0 };
  const now = { session: { id: 't' }, ctx: {}, config: {}, stamp: 'stamp' };
  const disk = new Map();
  const deps = { readJsonBody: async req => req, safeSessionId: id => id, send: (_, reply) => reply, json: value => value,
    WorkDataMaintenanceHooks: state.hooks, DurableJsonStore: { create: ({ file, defaultValue, validate }) => {
      const check = value => { assert.equal(value.schema, 1); assert.ok(validate(value)); return structuredClone(value); };
      return { read: async () => { const row = check(disk.get(file) || defaultValue); await state.reading; return row; }, write: async data => {
        disk.set(file, check(data));
        state.afterWrite?.(check(data));
      } };
    } },
    RuyiHyperLinkModules: { builtin: () => ({ keyed }) }, HyperLinkPage: { standing: async () => now }, enabledToolboxComponents: () => [{ id: 'kimodo' }],
    RuyiHyperLink: { entryFor: () => state.limited ? null : { _toolbox: 'kimodo' }, masterOf: async () => {
      state.reads++;
      await state.wait;
      return state.stale ? null : { a: { path: 'src', ref: 'ref0', sha256: 'orig', fps: 30 }, entry: { _toolbox: 'kimodo' }, row: { artifacts: [] } };
    }, call: (_, tool, args, ctx) => {
      state.calls.push([tool.toolName, args, ctx.dragIntermediate]);
      return call(tool.toolName, args, args.id || keyed(args.idempotencyKey));
    } },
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

test('motion handles validate before preview and Keep, including scopes and part-specific angle limits', async () => {
  const s = server(), at = { frame: 7, reach: 12 }, point = { ...at, position: [1, 2, 3] };
  const asked = [];
  s.v.helper.ask = async msg => { asked.push(msg); return { ok: true }; };
  const valid = [{ ...point, part: 'body', scope: 'whole' }, { ...point, part: 'head', scope: 'onward' },
    { ...at, part: 'chest', angles: { leanDegrees: 80, sideDegrees: -45, twistDegrees: 60 }, scope: 'until' },
    { ...at, part: 'head', angles: { yawDegrees: 80, pitchDegrees: -60 }, bezier: {in:[0,.5,.7,1],out:[0,.1,.8,.3]} }];
  for (const side of ['left', 'right']) {
    valid.push({ ...at, part: side + '-shoulder', angles: { raiseDegrees: 35, forwardDegrees: -25 } });
    for (const joint of ['elbow', 'knee']) valid.push({ ...at, part: side + '-' + joint, angles: { swivelDegrees: -120 } });
  }
  assert.ok((await s.send('move', { drags: valid.map(row => ({ ...row, source: 'ignored' })) })).ok);
  assert.deepEqual(asked.pop().drags, valid);
  for (const bad of [null, { ...point, part: 'nose' }, { ...point, part: 'chest' }, { ...point, part: 'head', angles: {} },
    ...[null, [], {}, {in:[0,1,1,0]}, {in:[.7,0,.5,1],out:[0,0,1,1]}, {in:[0,0,1,1],out:[0,1,1,NaN]},
        {in:[0,0,1,1],out:[0,2,1,0]}, {in:[0,1,1,0],out:[0,1,1,0],extra:true}].map(bezier=>({...point,part:'hips',bezier})),
    ...['future', '', null, false, 0].map(scope => ({ ...point, part: 'hips', scope })),
    ...[{}, [], null, { yawDegrees: NaN }, { pitchDegrees: 61 }, { yawDegrees: '5' }, { twistDegrees: 1 }].map(angles => ({ ...at, part: 'head', angles })),
    { ...at, part: 'left-shoulder', angles: { forwardDegrees: 31 } }, { ...at, part: 'left-knee', angles: { swivelDegrees: -121 } },
    { ...at, part: 'body', angles: { yawDegrees: 1 } }]) {
    for (const action of ['move', 'check', 'keep', 'kept']) assert.equal((await s.send(action, { drags: [bad] })).code, 'rlink.drag_list');
  }
  assert.deepEqual(asked, []);
  s.v.helper.ask = async () => ({ ok: false, code: 'unsupported' });
  assert.equal((await s.send('keep', { drags: valid })).code, 'rlink.drag_engine');
  s.v.helper.ask = async () => ({ ok: false, code: 'swivel_budget' });
  for (const action of ['move', 'check', 'keep']) {
    assert.deepEqual(await s.send(action, { drags: valid }), { code: 'rlink.drag_list', reason: 'swivel_budget' });
  }
  assert.deepEqual(s.calls, []);
});

test('Keep chains every pose and compose request, persists the count and binds scope to the receipt', async () => {
  const jobs = new Map();
  const s = server(async (name, args, id) => {
    const i = jobs.size + 1;
    if (name !== 'kimodo_status') jobs.set(id, { ok: true, rlink: { run: 'made', jobId: id, artifacts: [{ role: 'master', type: 'motion.clip', path: 'p' + i, ref: 'r' + i, sha256: 'h' + i }] } });
    return jobs.get(id);
  });
  const rows = [{ ...drags[0], part: 'body', scope: 'whole' }, { ...drags[0], part: 'left-hand' },
    { part: 'left-elbow', angles: { swivelDegrees: 12 }, frame: 5, reach: 10, scope: 'onward' }];
  const keyframe = (pose, base = {}) => ({ keyframe: { base: { source: 'ignore', blendFrames: 1, ...base }, poses: [{ frame: 5, ...pose }] } });
  const steps = [keyframe({ pelvis: { by: [.1, 0, 0] } }),
    { compose: { targets: [{ joint: 'left-hand', frame: 5, position: [0, 1, 0], falloffFrames: 15 }] } },
    keyframe({ leftHand: { position: [0, 1, 0], swivelDegrees: 12 } }, { degrees: 'added', blendFrames: 10 }),
    keyframe({ leftHand: { by: [0, .01, 0] } })];
  s.v.helper.ask = async msg => { assert.deepEqual(msg, { do: 'plan', drags: rows }); return { ok: true, steps }; };
  const result = await s.send('keep', { drags: rows });
  assert.deepEqual([result.ref, result.steps], ['r4', 4]);
  assert.deepEqual(s.calls.map(([name]) => name), ['motion_keyframe', 'motion_compose', 'motion_keyframe', 'motion_keyframe']);
  assert.equal(jobs.size, 4);
  for (const [j, [, args, intermediate]] of s.calls.entries()) {
    const source = j ? 'p' + j : 'src';
    assert.deepEqual(args.expectedSources, { [source]: j ? 'h' + j : 'orig' });
    assert.equal(intermediate, j < 3);
    assert.deepEqual(args.rlinkWork, j < 3 ? undefined : { from: 'ref0' });
    if (steps[j].compose) {
      assert.deepEqual(args.clips, [{ source }]);
      assert.deepEqual(args.targets, steps[j].compose.targets);
    } else {
      assert.deepEqual(args.base, { ...steps[j].keyframe.base, source });
      assert.deepEqual(args.poses, steps[j].keyframe.poses);
    }
  }
  assert.equal((await s.send('kept', { drags: rows })).ref, 'r4');
  assert.equal((await s.send('keep', { drags: [{ ...rows[0], scope: 'until' }, ...rows.slice(1)] })).code, 'rlink.drag_list');
});

for (const mode of ['interrupted', 'refused', 'uncertain']) test('step two ' + mode + ' after its ID is durable', async () => {
  const jobs = new Map();
  let second, refuse = mode === 'refused', unknown = mode === 'uncertain';
  const s = server(async (name, args, id) => {
    if (name === 'kimodo_status') return jobs.get(id) || (unknown ? { ok: false, error: 'No response' } :
      { ok: false, text: 'No job has this ID. Nothing was submitted under it.' });
    if (name === 'motion_compose' && refuse) {
      refuse = false;
      return { ok: false, code: 'motion.refused', executed: false };
    }
    const ref = name === 'motion_compose' ? 'final' : 'middle';
    jobs.set(id, { ok: true, rlink: { jobId: id, artifacts: [{ role: 'master', type: 'motion.clip', path: ref, ref, sha256: ref }] } });
    return jobs.get(id);
  });
  s.two = true;
  s.afterWrite = record => {
    if (record.jobs.length === 2 && !second) {
      second = record.jobs[1].id;
      assert.notEqual(second, record.jobs[0].id);
      if (!refuse) throw Error('interrupted before dispatch');
    }
  };
  const first = await s.send('keep');
  assert.equal(first.code || first.state, mode === 'refused' ? 'rlink.drag_half' : 'unknown');
  assert.equal(jobs.size, 1);
  const count = s.calls.length;
  const status = await s.send('kept');
  assert.equal(status.code || status.state, unknown ? 'unknown' : 'rlink.drag_half');
  assert.ok(s.calls.slice(count).every(([name, args]) => name === 'kimodo_status' && args.id === second));
  if (unknown) {
    assert.equal((await s.send('keep')).state, 'unknown');
    assert.equal(s.calls.filter(([name]) => name !== 'kimodo_status').length, 1);
    unknown = false;
  }
  assert.equal((await s.send('keep')).ref, 'final');
  assert.equal(s.calls.filter(([name]) => name === 'motion_keyframe').length, 1);
  const submits = s.calls.filter(([name]) => name === 'motion_compose');
  assert.deepEqual(submits.map(([, args]) => keyed(args.idempotencyKey)), mode === 'refused' ? [second, second] : [second]);
  assert.equal((await s.send('kept')).ref, 'final');
});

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
    const s = server(async (name, args, id) => ready ? done : { pending, state: pending ? 'running' : 'unknown', rlink: { jobId: id } });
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
