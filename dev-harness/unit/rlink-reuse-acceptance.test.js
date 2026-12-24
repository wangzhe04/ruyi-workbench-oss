'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

// HyperLink reuse acceptance tests against the compiled host, an inert MCP
// client and isolated project histories. No external process or model.
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-reuse-acceptance-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components');
const project = path.join(root, 'project');
for (const dir of [data, registry, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK:'1'
});
const serverId = 'toolbox-kimodo';
const config = { privacyModeV1:'off', toolbox:{ autoDiscover:true, disabled:[] },
  desktopMcp:{ enabled:false, autodetect:false }, externalMcpServers:[], autoImportMcpServers:false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({
  schema:1, id:'kimodo', kind:'mcp', version:'1.2.0',
  run:{ cwd:root, command:process.execPath, args:['--version'] }
}));
const app = loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpEntryFingerprint',
  'RuyiMotionAssessment','RuyiMotionBrief','RuyiMotionCoach','RuyiMotionEvidence','RuyiMotionPolicy','RuyiMotionPhases','RuyiMotionSequence','RuyiMotionTiming',
  'buildVolatileParts','classifyToolPacks','invalidateToolboxCache',
  'mcpClientFingerprints','recordNodeContinuation','evaluateNodeToolEvidence','classifyNodeResumeRisk','flushWorkbenchLogs','ManagedMcp']);
const link = app.RuyiHyperLink;
const entry = app.resolveExternalMcpServers(config).find(r=>r.id===serverId);
assert.equal(entry?._toolbox, 'kimodo');
const calls = [];
let response;
const client = { id:serverId, toolboxKimodo:true, tools:[{ name:'kimodo_status' },{ name:'kimodo_generate' }],
  async callTool(name,args){ calls.push({name,args}); return response; } };
app.mcpClients.set(serverId,client);
app.mcpClientFingerprints.set(serverId, app.mcpEntryFingerprint(entry));
const ctx = { session:{id:'test', cwd:project, mcpServers:[serverId]}, config, workingDir:project, canPoll:()=>true };
const schema = 'ruyi.hyperlink.v1';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const idFor = label => sha('job:' + label).slice(0, 32);
function complete(id, digest = 'c'.repeat(64)) {
  const file = 'jobs/' + id + '/01/motion.npz';
  return { ok:true, id, state:'done', files:[file], rlink:{ schema, profile:'motion', operation:'kimodo_generate',
    checks:[{ name:'artifact_integrity', status:'passed' }],
    artifacts:[{ path:file, role:'master', type:'motion.clip', sha256:digest, bytes:1024, frames:60, joints:77, fps:30 }] } };
}
async function status(value, context = ctx, extra) {
  response = value;
  return link.call(client,{ serverId, toolName:'kimodo_status' },{ id:value.id, ...(extra||{}) },context);
}
const contextFor = workspace => ({ ...ctx, workingDir: workspace, session: { ...ctx.session, cwd: workspace } });
after(async()=>{
  app.mcpClients.delete(serverId);
  app.mcpClientFingerprints.delete(serverId);
  await app.flushWorkbenchLogs();
  if (path.dirname(root) === temp && path.basename(root).startsWith('ruyi-rlink-reuse-acceptance-')) {
    fs.rmSync(root,{ recursive:true, force:true, maxRetries:3 });
  }
});

async function seedBase(context, label, digest) {
  const value = complete(idFor(label), digest || sha(label + '-master'));
  const reply = await status(value, context);
  assert.equal(reply.ok, true, JSON.stringify(reply).slice(0, 400));
  return { value, rlink:reply.rlink, artifact:reply.rlink.artifacts[0] };
}
// A motion_compose receipt whose only input covers [start, end) of baseArt.
// The edit window [20, 32) is disjoint from [0, 20).
function composed(id, baseArt, start = 0, end = 20) {
  const value = complete(id, sha('compose-' + id));
  const frames = end - start;
  value.rlink.artifacts[0].frames = frames;
  Object.assign(value.rlink, {
    operation:'motion_compose',
    settings:{ unreal:false },
    sources:[baseArt.path],
    sourceHashes:{ [baseArt.path]:baseArt.sha256 },
    timeline:{ ranges:[{ source:baseArt.path, sourceStart:start, sourceEnd:end, sourceFps:30,
      startFrame:0, endExclusive:frames }] }
  });
  return value;
}
// An approved partial generation batch that consumed [0, 20) of baseArt.
function partialBatch(id, baseArt) {
  const value = complete(id, sha('partial-' + id));
  const frames = 20;
  value.rlink.artifacts[0].frames = frames;
  value.state = 'partial';
  value.code = 'motion.partial';
  value.rlink.quality = { mode:'per_candidate', passed:false, acceptedCount:1, targetAccepted:2, totalSamples:2, maxTotalSamples:2,
    limits:{ maxRootStepMetres:1 }, attempts:[{ passed:false, seed:3, metrics:[{ maxRootStepMetres:.1 },{ maxRootStepMetres:3 }] }] };
  value.rlink.checks.push({ name:'numerical_quality', status:'partial' });
  Object.assign(value.rlink.artifacts[0], { candidate:1, metrics:{ maxRootStepMetres:.1 }, fidelity:'generated' });
  Object.assign(value.rlink, {
    sources:[baseArt.path], sourceHashes:{ [baseArt.path]:baseArt.sha256 },
    timeline:{ ranges:[{ source:baseArt.path, sourceStart:0, sourceEnd:frames, sourceFps:30,
      startFrame:0, endExclusive:frames }] }
  });
  return value;
}
// base -> downstream (disjoint [0,20)) and a same-digest replacement master,
// saved as a reusable plan on track 'scene'.
async function reusePlanFixture(label) {
  const context = contextFor(fs.mkdtempSync(path.join(root, label + '-')));
  const read = args => link.inspect(args, context, config);
  const write = args => link.inspect(args, context, config, true);
  const base = await seedBase(context, label + '-base', sha(label + '-master'));
  const replacement = await seedBase(context, label + '-replacement', base.artifact.sha256);
  assert.equal(replacement.artifact.sha256, base.artifact.sha256);
  const downValue = composed(idFor(label + '-down'), base.artifact, 0, 20);
  const downReply = await status(downValue, context);
  assert.equal(downReply.ok, true, JSON.stringify(downReply).slice(0, 300));
  const down = downReply.rlink;
  assert.equal((await write({ track:'scene', expectedRevision:0, run:base.rlink.run, digest:base.rlink.digest,
    ref:base.artifact.ref })).revision, 1);
  const saved = await write({ track:'scene', expectedRevision:1, run:replacement.rlink.run, digest:replacement.rlink.digest,
    ref:replacement.artifact.ref, planFrom:base.artifact.ref });
  assert.equal(saved.ok, true, JSON.stringify(saved).slice(0, 500));
  const planId = saved.plan.id;
  const nodeOf = async () => (await read({ action:'plan', planId })).plan.nodes.find(n=>n.run===down.run);
  const receiptBefore = (await read({ action:'inspect', run:down.run })).receipt;
  return { context, read, write, base, replacement, downValue, down, downRun:down.run, downId:downValue.id,
    planId, saved, nodeOf, receiptBefore };
}

test('same-digest replacement reuses downstream without a rebuild and still carries its recheck', async()=>{
  const context = contextFor(fs.mkdtempSync(path.join(root, 'same-digest-')));
  const read = args => link.inspect(args, context, config);
  const base = await seedBase(context, 'same-base', sha('shared-master-bytes'));
  const replacement = await seedBase(context, 'same-replacement', base.artifact.sha256);
  assert.equal(replacement.artifact.sha256, base.artifact.sha256);
  assert.notEqual(replacement.rlink.run, base.rlink.run);
  assert.notEqual(replacement.artifact.path, base.artifact.path);
  const downValue = composed(idFor('same-down'), base.artifact, 0, 20);
  const downReply = await status(downValue, context);
  assert.equal(downReply.ok, true, JSON.stringify(downReply).slice(0, 300));
  const downRun = downReply.rlink.run;
  const before = (await read({ action:'inspect', run:downRun })).receipt;
  const plan = await read({ action:'rebuild', ref:base.artifact.ref, replacement:replacement.artifact.ref });
  assert.equal(plan.ok, true, JSON.stringify(plan).slice(0, 500));
  // Identical bytes are not changed content: no recompose task, only reuse.
  assert.deepEqual(plan.tasks, []);
  assert.deepEqual(plan.reused, [downRun]);
  // Reuse never claims verification happened; it still demands kimodo_status.
  assert.deepEqual(plan.recheck, [{ run:downRun, tool:'kimodo_status', id:downValue.id }]);
  assert.deepEqual(plan.recheck.map(r=>r.run), plan.reused);
  const after = (await read({ action:'inspect', run:downRun })).receipt;
  assert.equal(after.verifiedAt, before.verifiedAt);
  const inspected = await read({ action:'inspect', run:downRun });
  assert.equal(inspected.cached, true);
  assert.equal(inspected.recheck, 'kimodo_status');
  // A disjoint impact query also offers reuse without a repair entry.
  const impact = await read({ action:'impact', ref:base.artifact.ref, startFrame:20, endFrame:32 });
  assert.equal(impact.ok, true, JSON.stringify(impact).slice(0, 500));
  assert.deepEqual(impact.reusable, [downRun]);
  assert.deepEqual(impact.needsRepair, []);
});

test('a connection closed during status verification leaves the cached downstream unverified and a later recheck recovers it without resubmission', async()=>{
  const f = await reusePlanFixture('disconnect-throw');
  const initial = await f.nodeOf();
  assert.equal(initial.kind, 'reuse');
  assert.equal(initial.state, 'review');
  assert.equal(initial.reason, 'unverified');
  assert.deepEqual(initial.resume, { tool:'kimodo_status', id:f.downId });
  const original = client.callTool;
  const before = calls.length;
  try {
    client.callTool = async (name, args) => { calls.push({ name, args }); throw Error('Connection closed'); };
    await assert.rejects(status(f.downValue, f.context), /Connection closed/);
    // The cached receipt is untouched and still unverified for reuse.
    const pendingNode = await f.nodeOf();
    assert.equal(pendingNode.state, 'review');
    assert.equal(pendingNode.reason, 'unverified');
    assert.deepEqual(pendingNode.resume, { tool:'kimodo_status', id:f.downId });
    const cached = await f.read({ action:'inspect', run:f.downRun });
    assert.equal(cached.cached, true);
    assert.equal(cached.recheck, 'kimodo_status');
    assert.equal(cached.receipt.state, 'done');
    assert.equal(cached.receipt.verifiedAt, f.receiptBefore.verifiedAt, 'a failed verification never advances verifiedAt');
    // Quick rebuild still pairs the reused entry with its recheck requirement.
    const quick = await f.read({ action:'rebuild', ref:f.base.artifact.ref, replacement:f.replacement.artifact.ref });
    assert.equal(quick.ok, true);
    assert.deepEqual(quick.recheck.find(r=>r.run===f.downRun), { run:f.downRun, tool:'kimodo_status', id:f.downId });
    // A later successful status by the same job ID recovers it without a new submission.
    await new Promise(resolve => setTimeout(resolve, 5));
    client.callTool = async (name, args) => { calls.push({ name, args }); return f.downValue; };
    const verified = await link.call(client,{ serverId, toolName:'kimodo_status' },{ id:f.downId, rlinkWait:0 },f.context);
    assert.equal(verified.ok, true, JSON.stringify(verified).slice(0, 400));
    assert.equal(verified.rlink.run, f.downRun);
    const recovered = await f.nodeOf();
    assert.equal(recovered.state, 'reuse');
    assert.equal(recovered.resultRun, f.downRun);
    assert(recovered.verifiedAt > f.saved.plan.created);
    const used = calls.slice(before);
    assert.equal(used.filter(c=>['kimodo_generate','motion_compose'].includes(c.name)).length, 0, JSON.stringify(used));
    assert(used.some(c=>c.name==='kimodo_status' && c.args.id===f.downId));
  } finally { client.callTool = original; }
});

test('an interrupted status verification leaves the cached downstream unverified and a later recheck recovers it without resubmission', async()=>{
  const f = await reusePlanFixture('disconnect-interrupt');
  const initial = await f.nodeOf();
  assert.equal(initial.kind, 'reuse');
  assert.equal(initial.state, 'review');
  assert.equal(initial.reason, 'unverified');
  const original = client.callTool;
  const before = calls.length;
  let release;
  try {
    client.callTool = (name, args) => {
      calls.push({ name, args });
      return new Promise(resolve => { release = () => resolve({ ok:true, id:args.id, state:'running' }); });
    };
    const controller = new AbortController();
    const pending = link.call(client,{ serverId, toolName:'kimodo_status' },{ id:f.downId, rlinkWait:120 },
      { ...f.context, signal:controller.signal });
    while (!release) await new Promise(resolve => setImmediate(resolve));
    controller.abort('user_steer');
    const interrupted = await pending;
    assert.equal(interrupted.code, 'rlink.interrupted', JSON.stringify(interrupted));
    assert.equal(interrupted.pending, true);
    assert.equal(interrupted.id, f.downId);
    assert.equal(interrupted.verifiedAt, undefined);
    assert.equal(interrupted.rlink?.run, f.downRun);
    release();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const afterInterrupt = await f.nodeOf();
    assert.equal(afterInterrupt.state, 'review');
    assert.equal(afterInterrupt.reason, 'unverified');
    assert.deepEqual(afterInterrupt.resume, { tool:'kimodo_status', id:f.downId });
    const cached = await f.read({ action:'inspect', run:f.downRun });
    assert.equal(cached.recheck, 'kimodo_status');
    assert.equal(cached.receipt.state, 'done');
    assert.equal(cached.receipt.verifiedAt, f.receiptBefore.verifiedAt, 'an interrupted verification never advances verifiedAt');
    const quick = await f.read({ action:'rebuild', ref:f.base.artifact.ref, replacement:f.replacement.artifact.ref });
    assert.equal(quick.ok, true);
    assert.deepEqual(quick.recheck.find(r=>r.run===f.downRun), { run:f.downRun, tool:'kimodo_status', id:f.downId });
    // Same job ID, fresh successful status, zero submissions.
    await new Promise(resolve => setTimeout(resolve, 5));
    client.callTool = async (name, args) => { calls.push({ name, args }); return f.downValue; };
    const verified = await link.call(client,{ serverId, toolName:'kimodo_status' },{ id:f.downId, rlinkWait:0 },f.context);
    assert.equal(verified.ok, true, JSON.stringify(verified).slice(0, 400));
    assert.equal(verified.rlink.run, f.downRun);
    const recovered = await f.nodeOf();
    assert.equal(recovered.state, 'reuse');
    assert.equal(recovered.resultRun, f.downRun);
    assert(recovered.verifiedAt > f.saved.plan.created);
    const used = calls.slice(before);
    assert.equal(used.filter(c=>['kimodo_generate','motion_compose'].includes(c.name)).length, 0, JSON.stringify(used));
    assert(used.some(c=>c.name==='kimodo_status' && c.args.id===f.downId));
  } finally { client.callTool = original; }
});

test('failed artifact integrity lists a downstream job for repair in impact and rebuild, never as reused', async()=>{
  const context = contextFor(fs.mkdtempSync(path.join(root, 'missing-output-')));
  const read = args => link.inspect(args, context, config);
  const base = await seedBase(context, 'missing-base', sha('missing-master'));
  const replacement = await seedBase(context, 'missing-replacement', base.artifact.sha256);
  const healthy = (await status(composed(idFor('missing-healthy'), base.artifact, 0, 20), context)).rlink;
  const damagedValue = composed(idFor('missing-damaged'), base.artifact, 0, 20);
  const damaged = (await status(damagedValue, context)).rlink;
  // Status reports a missing output file as failed artifact integrity.
  const missing = complete(damagedValue.id, damaged.artifacts[0].sha256);
  missing.rlink.checks = [{ name:'artifact_integrity', status:'failed' }];
  const reply = await status(missing, context);
  assert.equal(reply.ok, false, JSON.stringify(reply).slice(0, 400));
  assert.equal(reply.rlink.state, 'invalid');
  assert.deepEqual(reply.rlink.checks, [{ name:'artifact_integrity', status:'failed' }]);
  const impact = await read({ action:'impact', ref:base.artifact.ref, startFrame:20, endFrame:32 });
  assert.equal(impact.ok, true, JSON.stringify(impact).slice(0, 500));
  assert.deepEqual(impact.needsRepair, [damaged.run]);
  assert.deepEqual(impact.reusable, [healthy.run]);
  assert.equal(impact.reusable.includes(damaged.run), false);
  const plan = await read({ action:'rebuild', ref:base.artifact.ref, replacement:replacement.artifact.ref });
  assert.equal(plan.ok, true, JSON.stringify(plan).slice(0, 500));
  assert.deepEqual(plan.reused, [healthy.run]);
  assert.equal(plan.reused.includes(damaged.run), false);
  assert.equal(plan.recheck.some(r=>r.run===damaged.run), false);
  const task = plan.tasks.find(t=>t.run===damaged.run);
  assert(task, JSON.stringify(plan.tasks));
  assert.equal(task.action, 'review');
  assert.equal(task.reason, 'delivery_unavailable');
  assert.equal(task.state, 'invalid');
});

test('downstream jobs in invalid, failed, cancelled or partial states are never reusable or reused', async t=>{
  const scenarios = [
    { state:'invalid', storedState:'invalid', produce: async (context, down) => {
        // A delivered receipt whose producer check now fails.
        const failed = complete(down.value.id, down.rlink.artifacts[0].sha256);
        failed.rlink.checks = [{ name:'artifact_integrity', status:'passed' },
          { name:'outside_unchanged', status:'failed' }];
        const reply = await status(failed, context);
        assert.equal(reply.ok, false, JSON.stringify(reply).slice(0, 400));
        assert.equal(reply.rlink.state, 'invalid');
      } },
    { state:'unmet', storedState:'done', produce: async (context, down) => {
        // The files are as they were, and a later report has a check that failed.
        const later = structuredClone(down.value);
        later.rlink.checks.push({ name:'space_constraints', status:'failed' });
        const reply = await status(later, context);
        assert.deepEqual([reply.ok, reply.rlink.state, reply.quality_gate], [true, 'done', 'fail']);
      } },
    { state:'failed', storedState:'invalid', produce: async (context, down) => {
        const reply = await status({ ok:true, id:down.value.id, state:'failed', error:'Worker stopped' }, context);
        assert.equal(reply.ok, false, JSON.stringify(reply).slice(0, 400));
        assert.equal(reply.rlink.state, 'invalid');
      } },
    { state:'cancelled', storedState:'invalid', produce: async (context, down) => {
        const reply = await status({ ok:true, id:down.value.id, state:'cancelled' }, context);
        assert.equal(reply.ok, false, JSON.stringify(reply).slice(0, 400));
        assert.equal(reply.rlink.state, 'invalid');
      } },
    { state:'partial', storedState:'partial' }
  ];
  for (const scenario of scenarios) await t.test(scenario.state, async()=>{
    const context = contextFor(fs.mkdtempSync(path.join(root, 'state-' + scenario.state + '-')));
    const read = args => link.inspect(args, context, config);
    const base = await seedBase(context, 'state-' + scenario.state + '-base', sha(scenario.state + '-master'));
    const replacement = await seedBase(context, 'state-' + scenario.state + '-replacement', base.artifact.sha256);
    const healthy = (await status(composed(idFor(scenario.state + '-healthy'), base.artifact, 0, 20), context)).rlink;
    const badId = idFor(scenario.state + '-bad');
    let bad;
    if (scenario.state === 'partial') {
      const reply = await status(partialBatch(badId, base.artifact), context);
      assert.equal(reply.ok, false, JSON.stringify(reply).slice(0, 400));
      assert.equal(reply.rlink.state, 'partial');
      bad = { value:{ id:badId }, rlink:reply.rlink, baseArtifact:base.artifact };
    } else {
      const value = composed(badId, base.artifact, 0, 20);
      const reply = await status(value, context);
      assert.equal(reply.ok, true, JSON.stringify(reply).slice(0, 300));
      bad = { value, rlink:reply.rlink, baseArtifact:base.artifact };
      await scenario.produce(context, bad);
    }
    const healthyRun = healthy.run, badRun = bad.rlink.run;
    assert.notEqual(healthyRun, badRun);
    const impact = await read({ action:'impact', ref:base.artifact.ref, startFrame:20, endFrame:32 });
    assert.equal(impact.ok, true, JSON.stringify(impact).slice(0, 500));
    assert.equal(impact.reusable.includes(healthyRun), true, scenario.state + ': healthy sibling is offered for reuse');
    assert.equal(impact.reusable.includes(badRun), false, scenario.state + ': invalid downstream is not reusable');
    assert.equal(impact.nodes.find(n=>n.run===badRun)?.state, scenario.storedState,
      scenario.state + ': the downstream job is still visible in the graph with its non-delivered state');
    const plan = await read({ action:'rebuild', ref:base.artifact.ref, replacement:replacement.artifact.ref });
    assert.equal(plan.ok, true, JSON.stringify(plan).slice(0, 500));
    assert.equal(plan.reused.includes(healthyRun), true, scenario.state + ': healthy sibling is listed as reused');
    assert.equal(plan.reused.includes(badRun), false, scenario.state + ': invalid downstream is not reused');
    assert.equal(plan.recheck.some(r=>r.run===badRun), false);
    const task = plan.tasks.find(t=>t.run===badRun);
    assert.equal(task?.reason, 'delivery_unavailable', scenario.state + ': rebuild sends the invalid downstream to review');
    const knownInvalid = [badRun];
    const reuseResults = [...impact.reusable, ...plan.reused];
    const invalidInReuse = reuseResults.filter(run=>knownInvalid.includes(run));
    assert.equal(invalidInReuse.length, 0, scenario.state + ': known-invalid objects in reuse results: ' + JSON.stringify(invalidInReuse));
  });
});
