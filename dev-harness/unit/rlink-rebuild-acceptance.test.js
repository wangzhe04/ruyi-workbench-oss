'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

// Deliberately test the compiled host with the real registry, an inert client
// and an isolated project. No external process, account or model is required.
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-rebuild-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components');
const project = path.join(root, 'project');
for (const dir of [data, registry, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK: '1'
});
const serverId = 'toolbox-kimodo';
const config = { privacyModeV1:'off', toolbox:{ autoDiscover:true, disabled:[] },
  desktopMcp:{ enabled:false, autodetect:false }, externalMcpServers:[], autoImportMcpServers:false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({
  schema:1, id:'kimodo', kind:'mcp', version:'1.2.0',
  run:{ cwd:root, command:process.execPath, args:['--version'] }
}));
const internals = ['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpEntryFingerprint',
  'RuyiMotionAssessment','RuyiMotionBrief','RuyiMotionCoach','RuyiMotionEvidence','RuyiMotionPolicy','RuyiMotionPhases','RuyiMotionSequence','RuyiMotionTiming',
  'mcpClientFingerprints','toolCall','flushWorkbenchLogs'];
const schema = 'ruyi.hyperlink.v1';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const calls = [];
let response;
const client = {
  id:serverId, toolboxKimodo:true, tools:[
    { name:'kimodo_status' },
    { name:'kimodo_generate', inputSchema:{ type:'object', properties:{ idempotencyKey:{type:'string'}, expectedSources:{type:'object'} } } },
    { name:'motion_compose', inputSchema:{ type:'object', properties:{ idempotencyKey:{type:'string'}, expectedSources:{type:'object'} } } },
    { name:'motion_editor_import', inputSchema:{ type:'object', properties:{ idempotencyKey:{type:'string'}, expectedSources:{type:'object'} } } }
  ],
  async callTool(name, args) { calls.push({ name, args }); return response; }
};
const instances = [];
function openWorkbench() {
  const app = loadServerInternals(internals);
  instances.push(app);
  const entry = app.resolveExternalMcpServers(config).find(r => r.id === serverId);
  assert.equal(entry?._toolbox, 'kimodo');
  app.mcpClients.set(serverId, client);
  app.mcpClientFingerprints.set(serverId, app.mcpEntryFingerprint(entry));
  return { app, link: app.RuyiHyperLink, entry };
}
let active = openWorkbench();
const ctx = { session:{ id:'test', cwd:project, mcpServers:[serverId] }, config, workingDir:project, canPoll:()=>true };
const contextFor = workspace => ({ ...ctx, workingDir: workspace, session: { ...ctx.session, cwd: workspace } });
after(async () => {
  for (const app of instances) {
    app.mcpClients.delete(serverId);
    app.mcpClientFingerprints.delete(serverId);
    await app.flushWorkbenchLogs();
  }
  if (path.dirname(root) === temp && path.basename(root).startsWith('ruyi-rlink-rebuild-')) {
    fs.rmSync(root, { recursive:true, force:true, maxRetries:3 });
  }
});

function complete(id, digest = 'c'.repeat(64)) {
  const file = 'jobs/' + id + '/01/motion.npz';
  return { ok:true, id, state:'done', files:[file], rlink:{ schema, profile:'motion', operation:'kimodo_generate',
    checks:[{ name:'artifact_integrity', status:'passed' }],
    artifacts:[{ path:file, role:'master', type:'motion.clip', sha256:digest, bytes:1024, frames:60, joints:77, fps:30 }] } };
}
async function status(value, context) {
  response = value;
  return active.link.call(client, { serverId, toolName:'kimodo_status' }, { id:value.id }, context);
}
function submitTool(toolName, args, result, context) {
  response = result;
  return active.link.call(client, { serverId, toolName }, args, context);
}
function composeFor(id, clips, settings = { unreal:false }) {
  const value = complete(id, sha(id));
  // A compose job's delivered master is the job's top-level motion.npz.
  const masterPath = 'jobs/' + id + '/motion.npz';
  value.files = [masterPath];
  value.rlink.artifacts[0].path = masterPath;
  let end = 0;
  const sourceHashes = {};
  const ranges = clips.map(([master, startFrame, endFrame, blendFrames = 0]) => {
    sourceHashes[master.path] = master.sha256;
    const start = end - blendFrames;
    end = start + endFrame - startFrame;
    return { source:master.path, sourceStart:startFrame, sourceEnd:endFrame, sourceFps:30, startFrame:start, endExclusive:end };
  });
  value.rlink.artifacts[0].frames = end;
  Object.assign(value.rlink, { operation:'motion_compose', settings, sources:Object.keys(sourceHashes), sourceHashes, timeline:{ ranges } });
  return value;
}
function editorImport(id, source, verifyOnlyId) {
  const value = complete(id, sha('editor:' + id));
  const file = 'jobs/' + id + '/editor.json';
  value.files = [file];
  Object.assign(value.rlink, {
    operation:'motion_editor_import',
    sources:[source.path],
    sourceHashes:{ [source.path]: source.sha256 },
    editor:{ verifyOnlyId, project:'show', engine:'godot', asset:'Ruyi_' + verifyOnlyId,
      frames:source.frames, fps:30, tracks:78, revision:sha('revision:' + id), sha256:sha('asset:' + id), bytes:200,
      sampledFrames:[0, 30, source.frames - 1], reloaded:true },
    artifacts:[{ type:'editor.report', role:'report', bytes:128, sha256:sha('report:' + id), path:file }]
  });
  value.rlink.checks.push({ name:'editor_asset_reload', status:'passed' });
  return value;
}

// A produces B, B produces C; D is unrelated; E is a verified editor import of C.
// A2 is a producer-verified replacement for A.
async function scenario() {
  const callBase = calls.length;
  const workspace = fs.mkdtempSync(path.join(root, 'rebuild-'));
  const context = contextFor(workspace);
  const read = args => active.link.inspect(args, context, config);
  const write = args => active.link.inspect(args, context, config, true);
  const toolRead = args => active.app.toolCall('hyperlink', args, context);
  const submit = value => status(value, context);
  const ids = { A:'a1'.repeat(16), B:'b1'.repeat(16), C:'c1'.repeat(16), D:'d1'.repeat(16),
    E:'e1'.repeat(16), A2:'a2'.repeat(16) };
  const a = await submit(complete(ids.A, sha('A')));
  assert.equal(a.ok, true, JSON.stringify(a));
  const A = a.rlink;
  const b = await submit(composeFor(ids.B, [[A.artifacts[0], 0, 60]]));
  assert.equal(b.ok, true, JSON.stringify(b));
  const B = b.rlink;
  const c = await submit(composeFor(ids.C, [[B.artifacts[0], 0, 60]]));
  assert.equal(c.ok, true, JSON.stringify(c));
  const C = c.rlink;
  const d = await submit(complete(ids.D, sha('D')));
  assert.equal(d.ok, true, JSON.stringify(d));
  const D = d.rlink;
  const e = await submit(editorImport(ids.E, C.artifacts[0], C.jobId));
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal(e.rlink.state, 'done', JSON.stringify(e));
  assert.equal(e.rlink.delivery, 'editor_asset_reloaded', JSON.stringify(e));
  assert.equal(e.rlink.editor.reloaded, true, JSON.stringify(e));
  assert.equal(e.rlink.editor.verifyOnlyId, C.jobId);
  const E = e.rlink;
  const replacement = complete(ids.A2, sha('A-v2'));
  Object.assign(replacement.rlink, {
    sources:[A.artifacts[0].path],
    sourceHashes:{ [A.artifacts[0].path]: A.artifacts[0].sha256 },
    replaceRange:{ source:A.artifacts[0].path, startFrame:20, endFrame:30, generatedFrames:10, preservedFrames:50 }
  });
  replacement.rlink.checks.push({ name:'outside_unchanged', status:'passed' });
  const a2 = await submit(replacement);
  assert.equal(a2.ok, true, JSON.stringify(a2));
  const A2 = a2.rlink;
  return { callBase, workspace, context, read, write, toolRead, submit, ids, A, B, C, D, E, A2 };
}

async function savePlan(s) {
  const select = { track:'scene', expectedRevision:0, run:s.A.run, digest:s.A.digest, ref:s.A.artifacts[0].ref };
  assert.equal((await s.write(select)).revision, 1);
  const bind = { track:'scene', expectedRevision:1, run:s.A2.run, digest:s.A2.digest,
    ref:s.A2.artifacts[0].ref, planFrom:s.A.artifacts[0].ref };
  const saved = await s.write(bind);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  return saved;
}

test('replacing A schedules only B and C for recomputation and marks E as needing explicit import authorization', async () => {
  const s = await scenario();
  const options = await s.toolRead({ action:'rebuild', ref:s.A.artifacts[0].ref, replacement:s.A2.artifacts[0].ref });
  assert.equal(options.ok, true, JSON.stringify(options));
  const bTask = options.tasks.find(t => t.run === s.B.run);
  assert.equal(bTask?.action, 'recompose', JSON.stringify(options));
  assert.equal(options.tasks.length, 1, JSON.stringify(options.tasks));
  assert.equal(options.tasks.some(t => t.run === s.D.run), false, JSON.stringify(options.tasks));
  // Neither C (an indirect descendant) nor E (an editor import) is dispatched by the quick proposal.
  assert.equal(options.tasks.some(t => t.run === s.C.run || t.run === s.E.run), false, JSON.stringify(options.tasks));
  const saved = await savePlan(s);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(saved.executed, false, JSON.stringify(saved));
  const planView = await s.toolRead({ action:'plan', planId:saved.plan.id });
  assert.equal(planView.ok, true, JSON.stringify(planView));
  assert.equal(planView.executed, false, JSON.stringify(planView));
  const plan = planView.plan;
  const nodes = new Map(plan.nodes.map(n => [n.run, n]));
  const recompute = plan.nodes.filter(n => n.kind === 'rebuild' && n.operation === 'motion_compose')
    .map(n => n.run).sort();
  assert.deepEqual(recompute, [s.B.run, s.C.run].sort(), JSON.stringify(plan.nodes));
  assert.equal(nodes.has(s.D.run), false, 'the unrelated job D is not part of the plan');
  assert.equal(plan.nodes.some(n => n.run !== s.E.run && n.operation === 'motion_editor_import'), false,
    JSON.stringify(plan.nodes));
  const eNode = nodes.get(s.E.run);
  assert.equal(eNode?.operation, 'motion_editor_import', JSON.stringify(eNode));
  assert.equal(eNode.state, 'review', JSON.stringify(eNode));
  assert.equal(eNode.reason, 'authorization_required', JSON.stringify(eNode));
  assert.notEqual(eNode.state, 'done', JSON.stringify(eNode));
  assert.notEqual(eNode.state, 'reuse', JSON.stringify(eNode));
  const bNode = nodes.get(s.B.run);
  assert.equal(bNode.state, 'ready', JSON.stringify(bNode));
  assert.equal(bNode.arguments.clips[0].source, s.A2.artifacts[0].path, JSON.stringify(bNode.arguments));
  assert.equal(bNode.arguments.expectedSources[s.A2.artifacts[0].path], s.A2.artifacts[0].sha256);
  const cNode = nodes.get(s.C.run);
  assert.equal(cNode.state, 'waiting', JSON.stringify(cNode));
  assert.equal(cNode.parents.includes(s.B.run), true, JSON.stringify(cNode));
  assert.equal(plan.total, 3, JSON.stringify(plan));
  assert.equal(calls.slice(s.callBase).filter(c => c.name === 'motion_editor_import').length, 0);
});

test('reopening the workbench resumes B and C by job ID without resubmitting B, C or E', async () => {
  const s = await scenario();
  const saved = await savePlan(s);
  const planId = saved.plan.id;
  let plan = (await s.read({ action:'plan', planId })).plan;
  const bNode = plan.nodes.find(n => n.run === s.B.run);
  assert.equal(bNode.state, 'ready', JSON.stringify(bNode));
  const bJobId = bNode.resume.id;
  const bKey = bNode.arguments.idempotencyKey;
  assert.equal(bJobId, sha(schema + '/motion/' + bKey).slice(0, 32));
  const bNew = composeFor(bJobId, [[s.A2.artifacts[0], 0, 60]]);
  const bSubmitted = await submitTool('motion_compose', bNode.arguments, bNew, s.context);
  assert.equal(bSubmitted.ok, true, JSON.stringify(bSubmitted));
  const bVerified = await status(bNew, s.context);
  assert.equal(bVerified.ok, true, JSON.stringify(bVerified));
  const bArtifact = bVerified.rlink.artifacts[0];

  // Closing and reopening the workbench drops every in-memory cache; only disk remains.
  const beforeReopen = calls.length;
  const previousLink = active.link;
  active = openWorkbench();
  assert.notEqual(active.link, previousLink, 'reopening loads a fresh process-equivalent instance');
  const afterB = await s.read({ action:'plan', planId });
  assert.equal(afterB.ok, true, JSON.stringify(afterB));
  assert.equal(afterB.executed, false, JSON.stringify(afterB));
  assert.equal(calls.length, beforeReopen, 'reopening and rehydrating the plan submits nothing');
  plan = afterB.plan;
  const bDone = plan.nodes.find(n => n.run === s.B.run);
  assert.equal(bDone.state, 'done', JSON.stringify(plan.nodes));
  assert.equal(bDone.resultRun, bVerified.rlink.run, JSON.stringify(bDone));
  assert.equal(bDone.resultRef, bArtifact.ref, JSON.stringify(bDone));
  assert.equal(bDone.arguments, undefined, JSON.stringify(bDone));
  assert.equal(bDone.retry, undefined, JSON.stringify(bDone));
  assert.deepEqual(plan.nodes.filter(n => n.state === 'ready').map(n => n.run), [s.C.run], JSON.stringify(plan.nodes));
  assert.equal(plan.nodes.find(n => n.run === s.E.run).state, 'review', JSON.stringify(plan.nodes));
  assert.equal(plan.nodes.find(n => n.run === s.E.run).reason, 'authorization_required', JSON.stringify(plan.nodes));
  const cNode = plan.nodes.find(n => n.run === s.C.run);
  assert.equal(cNode.state, 'ready', JSON.stringify(plan.nodes));
  assert.equal(cNode.arguments.clips[0].source, bArtifact.path, JSON.stringify(cNode.arguments));
  assert.equal(cNode.arguments.expectedSources[bArtifact.path], bArtifact.sha256);
  const cJobId = cNode.resume.id;
  const cKey = cNode.arguments.idempotencyKey;
  assert.notEqual(cJobId, bJobId);

  const cNew = composeFor(cJobId, [[bArtifact, 0, 60]]);
  const cSubmitted = await submitTool('motion_compose', cNode.arguments, cNew, s.context);
  assert.equal(cSubmitted.ok, true, JSON.stringify(cSubmitted));
  const cVerified = await status(cNew, s.context);
  assert.equal(cVerified.ok, true, JSON.stringify(cVerified));

  const beforeSecondReopen = calls.length;
  active = openWorkbench();
  const afterC = await s.toolRead({ action:'plan', planId });
  assert.equal(afterC.ok, true, JSON.stringify(afterC));
  assert.equal(calls.length, beforeSecondReopen, 'a finished plan reopens without submitting anything');
  const finalPlan = afterC.plan;
  assert.equal(finalPlan.nodes.find(n => n.run === s.B.run).state, 'done', JSON.stringify(finalPlan.nodes));
  assert.equal(finalPlan.nodes.find(n => n.run === s.C.run).state, 'done', JSON.stringify(finalPlan.nodes));
  const eNode = finalPlan.nodes.find(n => n.run === s.E.run);
  assert.equal(eNode.state, 'review', JSON.stringify(eNode));
  assert.equal(eNode.reason, 'authorization_required', JSON.stringify(eNode));
  assert.equal(finalPlan.state, 'review', JSON.stringify(finalPlan));
  assert.equal(finalPlan.nodes.some(n => n.state === 'ready' || n.arguments || n.retry), false,
    JSON.stringify(finalPlan.nodes));

  // Count every fake client call across the whole scenario.
  const scenarioCalls = calls.slice(s.callBase);
  assert.deepEqual([...new Set(scenarioCalls.map(c => c.name))].sort(), ['kimodo_status', 'motion_compose'],
    JSON.stringify(scenarioCalls.map(c => c.name)));
  const submits = scenarioCalls.filter(c => c.name === 'motion_compose');
  assert.deepEqual(submits.map(c => c.args.idempotencyKey).sort(), [bKey, cKey].sort(),
    JSON.stringify(submits.map(c => c.args.idempotencyKey)));
  assert.equal(submits.length, 2, 'B and C are each submitted at most once');
  for (const key of [bKey, cKey]) {
    assert.equal(submits.filter(c => c.args.idempotencyKey === key).length, 1, key);
  }
  assert.equal(scenarioCalls.filter(c => c.name === 'motion_editor_import').length, 0,
    'E is never submitted automatically');
});

test('changing A again after the plan was saved makes the old plan stale and non-executable', async () => {
  const s = await scenario();
  const saved = await savePlan(s);
  const planId = saved.plan.id;
  const before = (await s.read({ action:'plan', planId })).plan;
  assert.equal(before.state, 'ready', JSON.stringify(before));
  const changed = await s.submit(complete(s.ids.A, sha('A-changed-again')));
  assert.equal(changed.ok, false, JSON.stringify(changed));
  assert.equal(changed.rlink?.state, 'invalid', JSON.stringify(changed));
  const after = await s.read({ action:'plan', planId });
  assert.equal(after.ok, true, JSON.stringify(after));
  assert.equal(after.executed, false, JSON.stringify(after));
  assert.equal(after.plan.state, 'stale', JSON.stringify(after.plan));
  assert(after.plan.nodes.every(n => n.state === 'stale' && n.reason === 'upstream_changed'),
    JSON.stringify(after.plan.nodes));
  assert(after.plan.nodes.every(n => n.arguments === undefined && n.retry === undefined),
    JSON.stringify(after.plan.nodes));
  assert.equal(after.plan.nodes.some(n => ['ready', 'waiting', 'running'].includes(n.state)), false,
    JSON.stringify(after.plan.nodes));
});

test('a failed C can be retried from C only and B is not recomputed', async () => {
  const s = await scenario();
  const saved = await savePlan(s);
  const planId = saved.plan.id;
  let plan = (await s.read({ action:'plan', planId })).plan;
  const bNode = plan.nodes.find(n => n.run === s.B.run);
  assert.equal(bNode.state, 'ready', JSON.stringify(bNode));
  const bKey = bNode.arguments.idempotencyKey;
  const bNew = composeFor(bNode.resume.id, [[s.A2.artifacts[0], 0, 60]]);
  assert.equal((await submitTool('motion_compose', bNode.arguments, bNew, s.context)).ok, true);
  const bVerified = await status(bNew, s.context);
  assert.equal(bVerified.ok, true, JSON.stringify(bVerified));
  const bArtifact = bVerified.rlink.artifacts[0];

  active = openWorkbench();
  plan = (await s.read({ action:'plan', planId })).plan;
  assert.equal(plan.nodes.find(n => n.run === s.B.run).state, 'done', JSON.stringify(plan.nodes));
  let cNode = plan.nodes.find(n => n.run === s.C.run);
  assert.equal(cNode.state, 'ready', JSON.stringify(cNode));
  const cKey = cNode.arguments.idempotencyKey;
  const cFailed = await submitTool('motion_compose', cNode.arguments,
    { ok:true, id:cNode.resume.id, state:'failed', error:'Engine stopped' }, s.context);
  assert.equal(cFailed.ok, false, JSON.stringify(cFailed));

  active = openWorkbench();
  const beforeReopen = calls.length;
  plan = (await s.read({ action:'plan', planId })).plan;
  assert.equal(calls.length, beforeReopen, 'rehydrating after a failure submits nothing');
  const bAfter = plan.nodes.find(n => n.run === s.B.run);
  cNode = plan.nodes.find(n => n.run === s.C.run);
  assert.equal(bAfter.state, 'done', JSON.stringify(plan.nodes));
  assert.equal(bAfter.arguments, undefined, JSON.stringify(bAfter));
  assert.equal(bAfter.retry, undefined, JSON.stringify(bAfter));
  assert.equal(cNode.state, 'failed', JSON.stringify(cNode));
  assert.equal(cNode.reason, 'failed', JSON.stringify(cNode));
  assert.equal(cNode.retry?.tool, 'motion_compose', JSON.stringify(cNode));
  const retryKey = cNode.retry.arguments.idempotencyKey;
  assert.notEqual(retryKey, cKey);
  assert.equal(cNode.retry.resume.id, sha(schema + '/motion/' + retryKey).slice(0, 32));
  assert.equal(cNode.retry.arguments.clips[0].source, bArtifact.path, JSON.stringify(cNode.retry.arguments));
  assert.equal(cNode.retry.arguments.expectedSources[bArtifact.path], bArtifact.sha256);
  const offering = plan.nodes.filter(n => n.arguments || n.retry).map(n => n.run);
  assert.deepEqual(offering, [s.C.run], JSON.stringify(plan.nodes));

  const cDone = composeFor(cNode.retry.resume.id, [[bArtifact, 0, 60]]);
  assert.equal((await submitTool('motion_compose', cNode.retry.arguments, cDone, s.context)).ok, true);
  const cVerified = await status(cDone, s.context);
  assert.equal(cVerified.ok, true, JSON.stringify(cVerified));
  active = openWorkbench();
  plan = (await s.read({ action:'plan', planId })).plan;
  assert.equal(plan.nodes.find(n => n.run === s.B.run).state, 'done', JSON.stringify(plan.nodes));
  assert.equal(plan.nodes.find(n => n.run === s.C.run).state, 'done', JSON.stringify(plan.nodes));
  assert.equal(plan.nodes.find(n => n.run === s.E.run).state, 'review', JSON.stringify(plan.nodes));

  const scenarioCalls = calls.slice(s.callBase);
  assert.deepEqual([...new Set(scenarioCalls.map(c => c.name))].sort(), ['kimodo_status', 'motion_compose'],
    JSON.stringify(scenarioCalls.map(c => c.name)));
  const submits = scenarioCalls.filter(c => c.name === 'motion_compose').map(c => c.args.idempotencyKey);
  assert.equal(submits.filter(k => k === bKey).length, 1, 'B is never recomputed');
  assert.equal(submits.filter(k => k === cKey).length, 1, JSON.stringify(submits));
  assert.equal(submits.filter(k => k === retryKey).length, 1, JSON.stringify(submits));
  assert.equal(submits.length, 3, JSON.stringify(submits));
  assert.equal(scenarioCalls.filter(c => c.name === 'motion_editor_import').length, 0);
});
