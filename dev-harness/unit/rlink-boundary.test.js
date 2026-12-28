'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

// Deliberately test the compiled host with the real registry, an inert client
// and an isolated project. No external process, account or model is required.
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-boundary-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components');
const project = path.join(root, 'project'), other = path.join(root, 'other');
for (const dir of [data, registry, project, other]) fs.mkdirSync(dir);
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
  'RuyiMotionAssessment','RuyiMotionLibrary','RuyiMotionBrief','RuyiMotionIntent','toolCall','RuyiMotionCoach','RuyiMotionEvidence','RuyiMotionPolicy','RuyiMotionPhases','RuyiMotionSequence','RuyiMotionTiming',
  'buildVolatileParts','buildBridgedCatalog','classifyToolPacks','invalidateToolboxCache',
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
const denied = { ...ctx, session:{...ctx.session, mcpServers:[]} };
const disabled = { ...ctx, config:{...config, toolbox:{autoDiscover:false}} };
const schema = 'ruyi.hyperlink.v1';
function complete(id, sha='c'.repeat(64)) {
  const file = 'jobs/' + id + '/01/motion.npz';
  return { ok:true, id, state:'done', files:[file], rlink:{schema,profile:'motion',operation:'kimodo_generate',
    checks:[{name:'artifact_integrity',status:'passed'}],
    artifacts:[{ path:file,role:'master', type:'motion.clip',sha256:sha,bytes:1024,frames:60,joints:77,fps:30 }] } };
}
async function status(value, context=ctx) {
  response = value;
  return link.call(client,{serverId,toolName:'kimodo_status'},{id:value.id},context);
}
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
// The store keys a project by its canonical real path, without case folding.
const storeOf = workspace => path.join(data, 'hyperlink', sha(fs.realpathSync.native(workspace)));
const contextFor = workspace => ({ ...ctx, workingDir: workspace, session: { ...ctx.session, cwd: workspace } });
async function stubbed(name, replacement, work) {
  const original = fs.promises[name];
  fs.promises[name] = (...args) => replacement(original.bind(fs.promises), ...args);
  try { return await work(); } finally { fs.promises[name] = original; }
}
after(async()=>{
  app.mcpClients.delete(serverId);
  app.mcpClientFingerprints.delete(serverId);
  await app.flushWorkbenchLogs();
  if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-boundary-')) {
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
});

test('project, session, privacy and component scope apply to cached receipt access', async()=>{
  const result = await status(complete('a'.repeat(32)));
  assert.equal(result.ok,true);
  const query = { action:'inspect', run:result.rlink.run };
  assert.equal((await link.inspect(query,ctx,config)).ok,true);
  for (const context of [denied,disabled,{...ctx,workingDir:other},{...ctx,config:{...config,privacyModeV1:'strict'}}]) {
    const read = await link.inspect(query,context,context.config);
    assert.equal(read.ok,false);
    assert(!JSON.stringify(read).includes(result.rlink.run));
  }
});

test('a helper in its own copy of the project shares the history, the selection and the registered files of the project', async()=>{
  // 2026-12-22: helpers got their own folder. The history was keyed by that folder, so they saw none of the project's, and what they registered was lost.
  const done = await status(complete('7c'.repeat(16))), copy = fs.mkdtempSync(path.join(root,'copy-'));
  const helper = {...ctx, workingDir:copy, projectDir:project};
  assert.equal((await link.inspect({action:'inspect',run:done.rlink.run},helper,config)).ok,true);
  assert.equal((await link.inspect({action:'inspect',run:done.rlink.run},{...ctx,workingDir:copy},config)).ok,false,'the copy itself has no history');
  const file = path.join(copy,'take.bvh'); fs.writeFileSync(file,'HIERARCHY one');
  const mine = await link.asset(file,helper,config);
  assert.equal(mine.ok,true,JSON.stringify(mine).slice(0,200));
  assert.equal((await link.inspect({action:'inspect',run:mine.rlink.run},ctx,config)).ok,true,'the main thread finds what the helper registered');
  const shared = path.join(project,'shared.bvh'); fs.writeFileSync(shared,'HIERARCHY two');
  assert.equal((await link.asset(shared,helper,config)).ok,true,'a file that only the project has');
  const outside = path.join(other,'x.bvh'); fs.writeFileSync(outside,'HIERARCHY three');
  assert.equal((await link.asset(outside,helper,config)).code,'rlink.scope');
});

test('native provider turns and subagents keep HyperLink; privacy mode still disables it', async()=>{
  // runOpenAiTurn and runSubAgentCore always execute inside ManagedMcp.runTurn.
  const inTurn = (work) => app.ManagedMcp.runTurn({}, work);
  assert.equal((await inTurn(() => link.inspect({action:'capabilities'},ctx,config))).ok,true);
  const result = await inTurn(() => status(complete('5a'.repeat(16))));
  assert.equal(result.rlink?.state,'done',JSON.stringify(result).slice(0,300));
  assert.equal((await inTurn(() => link.inspect({action:'inspect',run:result.rlink.run},ctx,config))).ok,true);
  const privateConfig = {...config,privacyModeV1:'strict'};
  assert.equal((await inTurn(() => link.inspect({action:'capabilities'},{...ctx,config:privateConfig},privateConfig))).code,'rlink.disabled');
});

test('stale client is not an escape from a disabled component or excluded server', async()=>{
  for (const context of [denied,disabled]) {
    const before = calls.length;
    const value = await status(complete('b'.repeat(32)),context);
    assert.equal(calls.length,before);
    assert.equal(value.ok,false);
  }
});

test('changed content revokes both receipt and proposal', async()=>{
  const id = 'c'.repeat(32);
  const initial = await status(complete(id));
  const args = { action:'compose',clips:[{ref:initial.rlink.artifacts[0].ref}] };
  assert.equal((await link.inspect(args,ctx,config)).ok,true);
  const changed = await status(complete(id,'d'.repeat(64)));
  assert.equal(changed.ok,false);
  assert.equal((await link.inspect(args,ctx,config)).ok,false);
});

test('a later terminal failure cannot be reported as a successful completed job', async()=>{
  const id = 'd'.repeat(32);
  assert.equal((await status(complete(id))).ok,true);
  const result = await status({ok:true,id,state:'failed',error:'Worker stopped'});
  assert.equal(result.ok,false);
});

test('receipt checks cannot be bypassed by overflowing the bounded copy', async()=>{
  const value = complete('e'.repeat(32));
  value.rlink.checks.push(...Array(23).fill({name:'metric',status:'passed'}),{name:'integrity',status:'failed'});
  assert.equal((await status(value)).ok,false);
});

test('a pending operation cannot fulfill a required completed tool call', async()=>{
  const id = 'f'.repeat(32), node={ attempts:1,minSuccessfulToolCalls:1 };
  const result = await status({ok:true,id,state:'running',stage:'queued'});
  assert.equal(result.pending,true);
  app.recordNodeContinuation(node,{type:'tool_use',name:'toolbox_kimodo__kimodo_status',id,input:{id}});
  app.recordNodeContinuation(node,{type:'tool_result',id,content:result,isError:!result.ok});
  assert.equal(app.evaluateNodeToolEvidence(node).ok,false);
});

test('late nonterminal responses cannot contradict a verified terminal receipt',async()=>{
  const id = '7'.repeat(32);
  assert.equal((await status(complete(id))).ok,true);
  for (const state of ['running','unknown-lifecycle']) {
    const late = await status({ok:true,id,state});
    assert.equal(late.ok,false);
    assert.equal(late.code,'rlink.stale_response');
  }
});

test('authorization revocation during preflight blocks the actual RPC', async()=>{
  const before = calls.length;
  const session = {...ctx.session};
  const result = await status(complete('8'.repeat(32)),{...ctx,session,recheck:async()=>{session.mcpServers=[];}});
  assert.equal(calls.length,before);
  assert.equal(result.ok,false);
});

test('selection in flight must not be auto-replayed as a read',()=>{
  const node={toolTier:'edit',attempts:1};
  app.recordNodeContinuation(node,{type:'tool_use',name:'hyperlink_select',id:'w',input:{}});
  assert.equal(app.classifyNodeResumeRisk(node).safe,false);
});

test('a role restricted to submission never polls and cannot inspect a motion receipt through a native tool', async()=>{
  const id = '1'.repeat(32);
  const before = calls.length;
  response = {ok:true,id,state:'running',stage:'queued'};
  const result = await link.call(client,{serverId, toolName:'kimodo_generate'},
    {segments:[],rlinkWait:1}, {...ctx,canPoll:()=>false});
  assert.deepEqual(calls.slice(before),[{name:'kimodo_generate',args:{segments:[]}}]);
  assert.equal(result.pending,true);
  const read = await link.inspect({action:'inspect',run:result.rlink.run},{...ctx,rlinkDenied:[serverId]},config);
  assert.equal(read.ok,false);
  // An authorized observer closes this legacy GPU job before the next test.
  await status({ok:true,id,state:'cancelled'});
});

test('an authorized legacy fallback never receives Workbench-only arguments', async()=>{
  const id = '2'.repeat(32);
  const before = calls.length;
  response = {ok:true,id,state:'running'};
  await link.call(client,{serverId, toolName:'kimodo_status'},
    {id,rlinkWait:1,wait:0}, {...ctx,restricted:true});
  assert.deepEqual(calls.slice(before),[{name:'kimodo_status',args:{id,wait:0}}]);
});

test('an answer that cannot be written down still reaches the caller and says so', async()=>{
  assert.equal((await link.inspect({action:'capabilities'},ctx,config)).persistence,true);
  const gone = {...ctx, workingDir:path.join(root,'removed project')};
  const result = await status(complete('3'.repeat(32)),gone);
  assert.equal(result.ok,true);
  assert.equal(result.rlink.recorded,false);
  assert.equal((await link.inspect({action:'inspect',run:result.rlink.run},ctx,config)).ok,false);
});

test('selection cannot advance from a stale revision or from an invalidated candidate', async()=>{
  const valid = await status(complete('4'.repeat(32)));
  const request = {track:'review',expectedRevision:0,run:valid.rlink.run,digest:valid.rlink.digest};
  assert.equal((await link.inspect(request,ctx,config,true)).revision,1);
  assert.equal((await link.inspect(request,ctx,config,true)).ok,false);
  const invalid = await status(complete(valid.id,'a'.repeat(64)));
  assert.equal(invalid.ok,false);
  assert.equal((await link.inspect({...request,expectedRevision:1},ctx,config,true)).ok,false);
  const head = await link.inspect({action:'selected',track:'review'},ctx,config);
  assert.equal(head.revision,1);
  assert.equal(head.state,'invalid');
});

test('typed receipts require real hash evidence and scalar type and role fields', async()=>{
  let i = 5;
  for (const change of [
    v => { v.rlink.checks = []; },
    v => { v.rlink.checks[0].status = ['passed']; },
    v => { v.rlink.checks.push({name:'source_integrity',status:'not good'}); },
    v => { v.rlink.artifacts[0].sha256 = 'bad'; },
    v => { v.rlink.artifacts[0].path = v.files[0] = 'jobs/'+'f'.repeat(32)+'/01/motion.npz'; }
  ]) {
    const value = complete(String(i++).repeat(32));
    change(value);
    assert.equal((await status(value)).ok,false);
  }
  // A file whose role or type cannot be read is there, and nobody takes it for a main file.
  for (const change of [v => { delete v.rlink.artifacts[0].role; }, v => { v.rlink.artifacts[0].type = ['motion.clip']; }]) {
    const value = complete(sha('unnamed '+i++).slice(0,32)), context = contextFor(fs.mkdtempSync(path.join(root,'unnamed-')));
    change(value);
    const reply = await status(value,context);
    assert.deepEqual([reply.rlink.state,reply.rlink.differs,reply.rlink.quality_gate],['done',['report'],'not_evaluated']);
    assert.equal((await link.inspect({action:'library'},context,config)).total,0);
  }
});

test('localized replacement skips disjoint outputs, replays hash-bound parents and excludes the patch itself',async()=>{
  const base=complete('58'.repeat(16),'4'.repeat(64));
  const orig=base.rlink.artifacts[0];
  orig.fidelity='generated';
  const ref=(await status(base)).rlink.artifacts[0].ref;
  const query=(args)=>link.inspect(args,ctx,config);
  const p=await query({action:'patch',ref,startFrame:20,endFrame:32,prompt:'Wave slowly.'});
  assert.equal(p.arguments.segments[0].seconds,1);
  assert.equal(p.arguments.expectedSources[orig.path],orig.sha256);
  const span={source:orig.path,startFrame:20,endFrame:32,generatedFrames:12,preservedFrames:48};
  const sourceHashes={[orig.path]:orig.sha256};
  const replacement=complete('59'.repeat(16),'5'.repeat(64));
  Object.assign(replacement.rlink,{replaceRange:span,sources:[orig.path],sourceHashes});
  replacement.rlink.checks.push({name:'outside_unchanged',status:'passed'});
  const next=(await status(replacement)).rlink.artifacts[0].ref;
  const cut=async(id,start,end)=>{
    const value=complete(id.repeat(16));
    value.rlink.artifacts[0].frames=end-start;
    Object.assign(value.rlink,{operation:'motion_compose',settings:{unreal:false,blender:false,alignHeading:false},
      sources:[orig.path],sourceHashes,timeline:{ranges:[{source:orig.path,sourceStart:start,sourceEnd:end,sourceFps:30,startFrame:0,endExclusive:end-start}]}});
    return (await status(value)).rlink.run;
  };
  const skipped=await cut('60',0,20), hit=await cut('61',31,50), alsoSkipped=await cut('62',32,40);
  const args={action:'rebuild',ref,replacement:next};
  const plan=await query(args);
  assert.deepEqual(plan.reused.sort(),[skipped,alsoSkipped].sort());
  assert.equal(plan.tasks.length,1);
  const task=plan.tasks[0];
  assert.equal(task.run,hit);
  assert.equal(task.arguments.clips[0].source,replacement.files[0]);
  assert.equal(task.arguments.expectedFrames,19);
  assert.equal(task.arguments.blender,false);
  assert.equal(task.arguments.idempotencyKey,(await query(args)).tasks[0].arguments.idempotencyKey);
  assert.equal((await query({...args,startFrame:21,endFrame:31})).ok,false);
  assert.equal((await query({action:'impact',ref,run:skipped})).ok,false);
  assert.equal((await link.inspect(args,denied,config)).ok,false);
  assert.equal(plan.recheck.length,2);
  assert.equal(plan.recheck.find(x=>x.run===skipped).id,'60'.repeat(16));
  // Losing a disjoint cut does not affect the edit geometry. It absolutely
  // changes whether its previous delivery is still usable.
  await status({id:'60'.repeat(16),state:'failed',code:'motion.artifact_changed',ok:true});
  const lost=await query(args);
  assert.deepEqual(lost.reused,[alsoSkipped]);
  assert.equal(lost.tasks.find(t=>t.run===skipped)?.reason,'delivery_unavailable');
  const impact=await query({action:'impact',ref,startFrame:20,endFrame:32});
  assert.deepEqual(impact.needsRepair,[skipped]);
  assert.deepEqual(impact.reusable,[alsoSkipped]);
  assert(impact.downstream.includes(skipped));
  assert(impact.nodes.some(n=>n.run===skipped && n.state==='invalid'));
  await status(complete(base.id,'6'.repeat(64)));
  assert.equal((await query(args)).ok,false);
  const graph=await query({action:'graph',run:hit});
  assert(graph.nodes.some(n=>n.state==='invalid'));
});

test('partial batches are never success, can only be selected explicitly and must prove candidate identity',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'partial-')));
  const partial=complete('71'.repeat(16));
  partial.state='partial';
  partial.code='motion.partial';
  partial.rlink.quality={mode:'per_candidate',passed:false,acceptedCount:1,targetAccepted:2,totalSamples:2,maxTotalSamples:2,
    limits:{maxRootStepMetres:1},attempts:[{passed:false,seed:3,metrics:[{maxRootStepMetres:0.1},{maxRootStepMetres:3}]}]};
  partial.rlink.checks.push({name:'numerical_quality',status:'partial'});
  Object.assign(partial.rlink.artifacts[0],{candidate:1,metrics:{maxRootStepMetres:0.1},fidelity:'generated'});
  const result=await status(partial,context);
  assert.equal(result.ok,false);
  assert.equal(result.rlink.state,'partial');
  const {run,digest}=result.rlink;
  const lib=await link.inspect({action:'library'},context,config);
  assert.equal(lib.items.length,1);
  const {ref,quality}=lib.items[0];
  assert.deepEqual([quality.acceptedCount,quality.targetAccepted,quality.passed],[1,2,false]);
  const choose={run,digest,track:'take',expectedRevision:0};
  assert.equal((await link.inspect(choose,context,config,true)).code,'rlink.candidate');
  assert.equal((await link.inspect({...choose,ref},context,config,true)).revision,1);
  const edit=extra=>link.inspect({action:'patch',ref,prompt:'Wave.',startFrame:2,endFrame:20,...extra},context,config);
  const patch=await edit({bodyPart:'right-arm',strength:.65,quality:{attempts:2,maxContactDriftMetres:.04}});
  assert.deepEqual([patch.arguments.replaceRange.bodyPart,patch.arguments.replaceRange.strength],['right-arm',.65]);
  for (const invalid of [{strength:0},{bodyPart:'hips'},{quality:{unknown:1}},{quality:{maxPenetrationMetres:.05}},
    {quality:{mode:'per_candidate',attempts:2,targetAccepted:3,maxRootStepMetres:1}}]) assert.equal((await edit(invalid)).ok,false);
  const bad=structuredClone(partial);
  bad.rlink.artifacts[0].candidate=2;
  const other=(await status(bad,context)).rlink;
  assert.deepEqual([other.state,other.artifacts[0].candidate,other.differs],['partial',1,['report']],'the recorded number stays, with a warning');
  const first=await status(bad,contextFor(fs.mkdtempSync(path.join(root,'partial-first-'))));
  assert.deepEqual([first.ok,first.rlink.state,first.rlink.differs,first.rlink.quality_gate],[false,'partial',['report'],'fail']);
  assert.equal(app.RuyiMotionEvidence.unprompted(first.rlink),false);
});

test('an automatic preview failure is partial even when every motion master passed its numerical checks',async()=>{
  for (const withQuality of [false,true]) {
    const context=contextFor(fs.mkdtempSync(path.join(root,'review-partial-')));
    const batch=complete('7b'.repeat(16));
    batch.code='motion.partial';
    batch.state='partial';
    const cause={candidate:1,reason:'preview_failed'};
    batch.rlink.checks.push({name:'preview_unavailable',status:'not_verified',...cause});
    Object.assign(batch.rlink.artifacts[0],{candidate:1,metrics:{maxRootStepMetres:.28}});
    if (withQuality) {
      batch.rlink.quality={mode:'strict',acceptedCount:1,targetAccepted:1,passed:true,limits:{maxRootStepMetres:.4},attempts:[]};
      batch.rlink.checks.push({name:'numerical_quality',status:'passed'});
    }
    const reply=await status(batch,context);
    assert.equal(reply.ok,false);
    assert.equal(reply.rlink.state,'partial');
    const lib=await link.inspect({action:'library'},context,config);
    assert.deepEqual(lib.items[0].reviewUnavailable,cause);
    assert.equal(lib.items[0].previews.length,0);
    batch.rlink.checks[1].candidate=2;
    assert.deepEqual((await status(batch,context)).rlink.reviewUnavailable,cause,'what cannot be read takes nothing away');
    const first=(await status(batch,contextFor(fs.mkdtempSync(path.join(root,'review-first-'))))).rlink;
    assert.deepEqual([first.state,first.reviewUnavailable,first.differs],['partial',undefined,['report']]);
  }
});

test('rebuild pins an affected diamond, verifies the side branch, and resumes through terminal retries by ID',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'plans-')));
  const read=args=>link.inspect(args,context,config);
  const write=args=>link.inspect(args,context,config,true);
  const base=complete('a1'.repeat(16),sha('base'));
  const orig=(await status(base,context)).rlink;
  const old=orig.artifacts[0];
  const patch=complete('a2'.repeat(16),sha('patch'));
  Object.assign(patch.rlink,{sources:[old.path],sourceHashes:{[old.path]:old.sha256},
    replaceRange:{source:old.path,startFrame:20,endFrame:30,generatedFrames:10,preservedFrames:50}});
  patch.rlink.checks.push({name:'outside_unchanged',status:'passed'});
  const alt=(await status(patch,context)).rlink;
  const cut=(id,clips,hashes)=>{
    const value=complete(id,sha(id));
    let end=0;
    const ranges=clips.map(c=>{
      const startFrame=end-(c.blendFrames||0);
      end=startFrame+c.endFrame-c.startFrame;
      return {source:c.source,sourceStart:c.startFrame,sourceEnd:c.endFrame,sourceFps:30,startFrame,endExclusive:end};
    });
    value.rlink.artifacts[0].frames=end;
    Object.assign(value.rlink,{operation:'motion_compose',settings:{unreal:false},sources:Object.keys(hashes),sourceHashes:hashes,timeline:{ranges}});
    return value;
  };
  const make=(id,...clips)=>cut(id.repeat(16),clips.map(([a,startFrame,endFrame,blendFrames])=>({source:a.path,startFrame,endFrame,blendFrames})),
    Object.fromEntries(clips.map(([a])=>[a.path,a.sha256])));
  const side=make('a3',[old,0,20]);
  const cached=(await status(side,context)).rlink;
  const hit=(await status(make('a4',[old,0,10],[old,28,48,4]),context)).rlink;
  const child=(await status(make('a5',[cached.artifacts[0],0,20],[hit.artifacts[0],0,26,6]),context)).rlink;
  const select={track:'scene',expectedRevision:0,run:orig.run,digest:orig.digest,ref:old.ref};
  assert.equal((await write(select)).revision,1);
  const bind={track:'scene',expectedRevision:1,run:alt.run,digest:alt.digest,ref:alt.artifacts[0].ref,planFrom:old.ref};
  assert.equal((await write({...bind,expectedRevision:0})).code,'rlink.conflict');
  const saved=await write(bind);
  assert.equal(saved.ok,true,JSON.stringify(saved));
  const {id}=saved.plan, query={action:'plan',planId:id};
  assert.equal((await write(bind)).plan.id,id);
  assert.equal((await read({action:'selected',track:'scene'})).ref,old.ref);
  assert.equal((await read({action:'plans'})).items[0].total,3);
  assert.equal((await link.inspect(query,{...context,session:{...context.session,mcpServers:[]}},config)).ok,false);
  const node=async run=>(await read(query)).plan.nodes.find(n=>n.run===run);
  assert.equal((await node(cached.run)).reason,'unverified');
  assert.equal((await node(child.run)).state,'waiting');
  const b=await node(hit.run);
  assert.equal(b.state,'ready');
  assert(b.arguments.clips.every(c=>c.source===alt.artifacts[0].path));
  assert.equal(b.resume.id,sha(schema+'/motion/'+b.arguments.idempotencyKey).slice(0,32));
  await status({id:b.resume.id,ok:true,state:'running'},context);
  assert.equal((await node(hit.run)).state,'running');
  await status({id:b.resume.id,ok:true,state:'failed'},context);
  const retry=await node(hit.run);
  assert.equal(retry.state,'failed');
  assert.notEqual(retry.retry.resume.id,b.resume.id);
  const deliver=async task=>(await status(cut(task.resume.id,task.arguments.clips,task.arguments.expectedSources),context)).rlink;
  const result=await deliver(retry.retry);
  assert.equal((await node(hit.run)).resultRun,result.run);
  assert.equal((await node(child.run)).state,'waiting');
  await status(side,context);
  assert.equal((await node(cached.run)).state,'reuse');
  const c=await node(child.run);
  assert.equal(c.state,'ready');
  assert.equal(c.arguments.clips[1].source,result.artifacts[0].path);
  await deliver(c);
  assert.equal((await read(query)).plan.state,'done');
  const second=await write({...bind,track:'other',expectedRevision:0});
  const verifyAgain=second.plan.nodes.find(n=>n.run===hit.run);
  assert.equal(verifyAgain.reason,'unverified');
  assert.equal(verifyAgain.resume.id,retry.retry.resume.id);
  assert.equal(second.plan.nodes.find(n=>n.run===child.run).state,'waiting');
  await deliver(retry.retry);
  assert.equal((await read({action:'plan',planId:second.plan.id})).plan.nodes.find(n=>n.run===hit.run).state,'done');
  assert.equal((await write({...select,expectedRevision:1})).revision,2);
  const stale=(await read(query)).plan;
  assert.equal(stale.state,'stale');
  assert(stale.nodes.every(n=>!n.arguments && !n.retry));
  await status({id:side.id,state:'failed',ok:true,code:'motion.artifact_changed'},context);
  assert.equal((await read({action:'plan',planId:second.plan.id})).plan.state,'stale');
});

test('review references require the exact parent and candidate; selection keeps validated layers',async()=>{
  const projectCtx=contextFor(fs.mkdtempSync(path.join(root,'candidates-')));
  const read=args=>link.inspect(args,projectCtx,config);
  const write=args=>link.inspect(args,projectCtx,config,true);
  const v=complete('8a'.repeat(16));
  const a=v.rlink.artifacts[0];
  Object.assign(a,{candidate:1,skeleton:'somaskel77',seed:0,batch:1,sample:1,metrics:{contactPairs:30,contactChannelPairs:120,privateText:'omit'}});
  const b={...a,path:a.path.replace('/01/','/02/'),candidate:2,sample:2,sha256:sha('other')};
  const preview={path:'motions/'+v.id+'/review.mp4',type:'video',role:'preview',candidate:1,sourceSha256:a.sha256,
    sourceStart:0,sourceEnd:30,sourceFps:30,frameAligned:true,fps:30,frames:30,bytes:128,sha256:sha('proxy')};
  v.rlink.artifacts.push(b,preview);
  v.files.push(b.path,preview.path);
  const {run,digest,artifacts}= (await status(v,projectCtx)).rlink;
  const [one,two]=artifacts;
  const external=complete('8b'.repeat(16));
  Object.assign(external.rlink,{operation:'kimodo_review',sources:[a.path],sourceHashes:{[a.path]:a.sha256},
    artifacts:[{...preview,path:'motions/'+external.id+'/review.mp4',candidate:2,sourceSha256:b.sha256}]});
  external.files=[external.rlink.artifacts[0].path];
  await status(external,projectCtx);
  const list=await read({action:'library',query:'SOMA',framesMin:60,limit:1,offset:1});
  assert.equal(list.total,2);
  assert.equal(list.items.length,1);
  assert.equal(list.items[0].ref,two.ref);
  assert.deepEqual(list.items[0].previews,[]);
  assert.deepEqual(one.metrics,{contactPairs:30,contactChannelPairs:120});
  const compared=await read({action:'compare',ref:two.ref,otherRef:one.ref});
  assert.equal(compared.candidates[1].previews[0].ref,artifacts[2].ref);
  assert.equal(compared.candidates[1].previews[0].frameAligned,true);
  assert.deepEqual(compared.candidates[0].previews,[]);
  assert.equal((await read({action:'compare',ref:one.ref,otherRef:one.ref})).ok,false);
  const track='walk';
  assert.equal((await write({run,track,digest,expectedRevision:0,ref:one.ref,layers:[
    {ref:one.ref,atMs:100},{event:'beat',atMs:450}]})).revision,1);
  assert.equal((await write({run,track,digest,expectedRevision:1,ref:two.ref,preserveLayers:true})).revision,2);
  assert.equal((await read({action:'timeline',track})).tracks[0].ref,two.ref);
  assert.equal((await read({action:'timeline',track,revision:1})).tracks[0].ref,one.ref);
  assert.equal((await read({action:'timeline',track})).events[0].event,'beat');
  assert.equal((await read({action:'tracks'})).tracks[0].track,track);
  assert.equal((await write({run,track,digest,expectedRevision:2,ref:one.ref,layers:[
    {ref:one.ref,atMs:0},{ref:artifacts[2].ref,atMs:0,dependsOn:[0]}]})).revision,3);
  assert.equal((await write({run,track,digest,expectedRevision:3,ref:two.ref,preserveLayers:true})).code,'rlink.layers');
  assert.equal((await read({action:'selected',track})).revision,3);
  assert.deepEqual((await link.inspect({action:'library'},{...projectCtx,session:denied.session},config)).items,[]);
});

test('observe includes late root, rotation and contact peaks in bounded windows',async()=>{
  const v=complete('8c'.repeat(16));
  v.rlink.seams=[{startFrame:0,endExclusive:60,peakPair:[49,50],rotationPeakPair:[28,29],contactPeakPair:[57,58]}];
  const {run}=(await status(v)).rlink;
  const plan=await link.inspect({action:'observe',run},ctx,config);
  assert.equal(plan.partial,true);
  assert(plan.windows.every(w=>w.endFrame-w.firstFrame<=20 && w.endFrame<=60));
  for (const i of [0,28,29,49,50,57,58,59]) assert(plan.windows.some(w=>w.firstFrame<=i && i<w.endFrame));
});

test('verification-only reports bind the original asset to the new job without accepting arbitrary aliases',async()=>{
  const prior='81'.repeat(16);
  const spot={xMetres:1.5,zMetres:-.7,yawDegrees:12.5};
  const malformed=[...[181,'12',null].map(yawDegrees=>({placement:{...spot,yawDegrees}})),...[0,-1,101,'1',null].map(characterScale=>({characterScale}))];
  for (const [id,verifyOnlyId,expected,extra] of [['82',prior,true],['83',undefined,false],['84','bad',false],['85','85'.repeat(16),false],
    ...[.2,4.4].map((characterScale,i)=>['c'+i,prior,true,{characterScale}]),...malformed.map((extra,i)=>['a'+i,prior,false,extra])]) {
    const v=complete(id.repeat(16)), source='jobs/'+('80'.repeat(16))+'/motion.npz';
    const file='jobs/'+v.id+'/editor.json';
    v.files=[file];
    Object.assign(v.rlink,{operation:'motion_editor_import',sources:[source],sourceHashes:{[source]:sha('src')},
      editor:{verifyOnlyId,project:'show',engine:'godot',asset:'Ruyi_'+prior,frames:60,fps:30,tracks:78,revision:sha('r'),
        sha256:sha('a'),bytes:200,sampledFrames:[0,30,59],reloaded:true,placement:{...spot,note:'engine text'},characterScale:1.12,...extra},
      artifacts:[{type:'editor.report',role:'report',bytes:128,sha256:sha('report'),path:file}]});
    v.rlink.checks.push({name:'editor_asset_reload',status:'passed'});
    const outcome=await status(v);
    // The files are there either way. An asset that is not shown to be the right one, or a place that cannot be read, is left out.
    assert.deepEqual([outcome.ok,outcome.rlink.differs],[true,expected?undefined:['report']],JSON.stringify(extra));
    if (!expected) {
      assert.equal(!!outcome.rlink.editor,!!extra);
      for (const key of Object.keys(extra||{})) assert.equal(outcome.rlink.editor[key],undefined);
      continue;
    }
    assert.equal(outcome.rlink.editor.verifyOnlyId,prior);
    const {receipt}=await link.inspect({action:'inspect',run:outcome.rlink.run,query:'motion'},ctx,config);
    assert.deepEqual([receipt.editor.placement,receipt.editor.characterScale],[spot,extra?.characterScale??1.12]);
    assert.match(receipt.note,/^Put the actor at placement.*Turn the actor by yawDegrees about Y\. The character is characterScale times.*motion_keyframe/);
  }
});

test('manual frame alignment preserves cue precision and history, and cannot shift hidden or dependent media',async()=>{
  const workspace=fs.mkdtempSync(path.join(root,'sync-')),context=contextFor(workspace);
  const read=(action,extra={})=>link.inspect({action,track:'dialog',...extra},context,config);
  const {run,digest,artifacts}=(await status(complete('73'.repeat(16)),context)).rlink;
  const ref=artifacts[0].ref;
  const save=(expectedRevision,changes)=>link.inspect({track:'dialog',run,digest,ref,expectedRevision,...changes},context,config,true);
  const file=path.join(workspace,'secret.srt');
  fs.writeFileSync(file,'1\n00:00:00,600 --> 00:00:01,000\nnever expose me');
  const sub=(await link.asset(file,context,config)).rlink.artifacts[0];
  const media=await read('media');
  assert.equal(media.items[0].ref,sub.ref);
  assert.equal(media.items[0].precision,'cue');
  assert.equal(media.items[0].cueCount,1);
  assert(!/secret|never expose/.test(JSON.stringify(media)));
  const clip={ref,atMs:50,inMs:100,outMs:1800};
  assert.equal((await save(0,{layers:[clip]})).revision,1);
  const caption={ref:sub.ref,atMs:100,lane:'cc'};
  assert.equal((await save(1,{preserveLayers:true,addLayer:caption})).revision,2);
  const anchor={motionIndex:0,sourceFrame:10,cueLayer:1,cueIndex:0,edge:'start',offsetMs:-25};
  const proposal=await read('align',{anchor,revision:2});
  assert.equal(proposal.frameMs,675);
  assert.equal(proposal.cueMs,700);
  assert.equal(proposal.toMs,442);
  assert.equal(proposal.deltaMs,392);
  assert.equal(proposal.cueSha256,sub.sha256);
  assert.equal((await read('selected')).revision,2);
  for (const bad of [{sourceFrame:1},{sourceFrame:54},{cueIndex:5},{edge:'middle'},{offsetMs:60001},{offsetMs:-2000},{move:'cue'}])
    assert.equal((await read('align',{anchor:{...anchor,...bad}})).ok,false,JSON.stringify(bad));
  assert.equal((await save(2,{preserveLayers:true,anchor})).revision,3);
  assert.equal((await save(2,{preserveLayers:true,anchor})).code,'rlink.conflict');
  assert.equal((await read('align',{anchor})).deltaMs,0);
  assert.equal((await read('timeline')).anchor.cueSha256,sub.sha256);
  assert.equal((await read('timeline',{revision:2})).tracks[0].atMs,50);
  assert.equal((await save(3,{preserveLayers:true,marker:{event:'step',atMs:675}})).anchor.precision,'cue');
  const move={...anchor,move:'cue',offsetMs:-100};
  assert.equal((await save(4,{preserveLayers:true,anchor:move})).anchor.toMs,175);
  assert.equal((await read('align',{anchor:move})).deltaMs,0);
  assert.equal((await save(5,{layers:[clip,{...caption,dependsOn:[0]}]})).revision,6);
  assert.equal((await read('align',{anchor})).code,'rlink.dependency');
  assert.equal((await save(6,{preserveLayers:true,anchor})).code,'rlink.dependency');
  assert.equal((await read('selected')).revision,6);
  assert.equal((await save(6,{layers:[clip,{...caption,inMs:700}]})).revision,7);
  assert.equal((await read('align',{anchor})).code,'rlink.timing');
});

test('cue proposals are pinned, reversible edits with bounded gestures, silence, duplicate suppression and no transcript',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'cue-plan-')));
  const file=path.join(context.workingDir,'take.srt');
  fs.writeFileSync(file,'1\n00:00:00,600 --> 00:00:01,200\nprivate words\n\n2\n00:00:02,000 --> 00:00:02,700\nsilence\n');
  const cue=(await link.asset(file,context,config)).rlink.artifacts[0];
  const master=(await status(complete('ad'.repeat(16)),context)).rlink;
  const ref=master.artifacts[0].ref;
  const read=(action,extra={})=>link.inspect({track:'voice',action,...extra},context,config);
  const write=(expectedRevision,extra={})=>link.inspect({track:'voice',expectedRevision,run:master.run,digest:master.digest,ref,...extra},context,config,true);
  const layers=[{ref,atMs:30},{ref:cue.ref,atMs:100}];
  assert.equal((await write(0,{layers})).revision,1);
  const params={cueLayer:1,motionIndex:0,sourceFrame:1,pauseMs:500,mode:'motion'};
  const preview=await read('suggest',params);
  assert.equal(preview.precision,'cue');
  assert.equal(preview.shift.toMs,667);
  assert.equal(preview.shift.deltaMs,637);
  assert.equal(preview.cueSha256,cue.sha256);
  assert.equal(preview.partial,false);
  assert.deepEqual(preview.items.map(i=>[i.event,i.atMs]),[['voice_start',700],['gesture',1000],
    ['voice_pause',1300],['voice_start',2100],['gesture',2450],['voice_end',2799]]);
  assert.equal(preview.items[2].pauseMs,800);
  assert.equal((await read('selected')).revision,1);
  assert(!JSON.stringify(preview).includes('private words'));
  assert.equal((await read('suggest',{...params,pauseMs:1000})).total,4);
  assert.deepEqual((await read('suggest',{cueLayer:1,startMs:950,endMs:1050})).items.map(i=>i.atMs),[1000]);
  for (const bad of [{cueLayer:0},{pauseMs:1},{mode:'replace'},{motionIndex:1},{sourceFrame:60}])
    assert.equal((await read('suggest',{...params,...bad})).ok,false);
  const suggestion={...params,proposalId:preview.proposalId};
  for (const changed of [{items:[]},{pauseMs:501},{proposalId:'0'.repeat(64)},{sourceFrame:2}])
    assert.equal((await write(1,{preserveLayers:true,suggestion:{...suggestion,...changed}})).ok,false);
  const committed=await write(1,{preserveLayers:true,suggestion});
  assert.equal(committed.revision,2);
  const current=await read('timeline');
  assert.equal(current.suggestion.events,6);
  assert.equal(current.events.length,6);
  assert.equal(current.tracks[0].atMs,667);
  assert.equal((await read('suggest',params)).total,0);
  assert.equal((await write(2,{preserveLayers:true,suggestion})).code,'rlink.conflict');
  assert.equal((await write(2,{restoreRevision:2})).ok,false);
  assert.equal((await write(2,{restoreRevision:1})).revision,3);
  const restored=await read('timeline');
  assert.equal(restored.restoredFrom,1);
  assert.equal(restored.tracks[0].atMs,30);
  assert.equal(restored.events.length,0);
  assert.equal((await read('timeline',{revision:2})).events.length,6);
  assert.equal((await write(3,{layers:[layers[0],{...layers[1],dependsOn:[0]}]})).revision,4);
  assert.equal((await read('suggest',params)).code,'rlink.dependency');
  assert.equal((await write(4,{layers:[...layers,...Array.from({length:45},(_,atMs)=>({event:'beat',atMs}))]})).revision,5);
  const bounded=await read('suggest',{cueLayer:1});
  assert.equal(bounded.total,6);
  assert.equal(bounded.partial,true);
  assert.equal(bounded.items.length,1);
  assert.equal((await write(5,{preserveLayers:true,suggestion:{cueLayer:1,proposalId:bounded.proposalId}})).revision,6);
  assert.equal((await read('timeline')).events.length,46);
  assert.equal((await write(6,{restoreRevision:2,marker:{event:'wrong',atMs:0}})).ok,false);
  const fresh=(await status(complete('ae'.repeat(16)),context)).rlink;
  const choose={ref:fresh.artifacts[0].ref,run:fresh.run,digest:fresh.digest};
  assert.equal((await write(6,{...choose,layers:[{ref:choose.ref,atMs:0}]})).revision,7);
  assert.equal((await write(7,{...choose,restoreRevision:1})).ref,ref);
  assert.equal((await read('timeline')).tracks[0].ref,ref);
  await status({id:fresh.jobId,state:'failed',ok:true,code:'motion.artifact_changed'},context);
  assert.equal((await write(8,{restoreRevision:7})).code,'rlink.stale');
  assert.equal((await read('selected')).revision,8);
});

test('an explicit dialogue draft uses visible cue edges, keeps the ledger read-only and spends nothing',async()=>{
  const c=contextFor(fs.mkdtempSync(path.join(root,'draft-dialogue-')));
  const file=path.join(c.workingDir,'timing.srt');
  fs.writeFileSync(file,['1\n00:00:00,000 --> 00:00:01,200\nprivate-one',
    '2\n00:00:01,500 --> 00:00:03,300\nprivate-two','3\n00:00:04,800 --> 00:00:09,000\nprivate-three'].join('\n\n')+'\n');
  const cue=(await link.asset(file,c,config)).rlink.artifacts[0];
  const a=(await status(complete('b9'.repeat(16)),c)).rlink;
  const ref=a.artifacts[0].ref,track='script',layers=[{ref,atMs:0},{ref:cue.ref,atMs:1200}];
  const save=(expectedRevision,extra)=>link.inspect({track,ref,run:a.run,digest:a.digest,expectedRevision,...extra},c,config,true);
  assert.equal((await save(0,{layers})).revision,1);
  const preview=(suggestion,revision=1)=>link.inspect({track,action:'suggest',revision,suggestion},c,config);
  const beats=[{cueIndex:0,edge:'start',action:'stop-hand'},{cueIndex:1,edge:'start',action:'step'},
    {cueIndex:1,edge:'end',action:'lower-hand',hand:'left'},{cueIndex:2,edge:'start',action:'look-up'}];
  const plan={mode:'dialogue',cueLayer:1,beats};
  const draft=await preview(plan);
  assert.equal(draft.ok,true,JSON.stringify(draft));
  assert.equal(draft.precision,'cue');
  assert.equal(draft.cueRef,cue.ref);
  assert.equal(draft.cueSha256,cue.sha256);
  assert.deepEqual([draft.startMs,draft.endMs,draft.frames],[1200,10200,270]);
  assert.deepEqual(draft.beats.map(b=>[b.sourceFrame,b.endFrame,b.errorMs,b.hand]),[
    [0,45,0,'right'],[45,99,0,undefined],[99,144,0,'left'],[144,270,0,undefined]]);
  assert.deepEqual(draft.brief.phases,[{activity:'interaction',seconds:1.5,gesture:'stop-hand',hand:'right'},
    {activity:'step',seconds:1.8,criteria:{stepsMin:1,stepsMax:1}},
    {activity:'interaction',seconds:1.5,gesture:'lower-hand',hand:'left'},{activity:'interaction',seconds:4.2,gesture:'look-up'}]);
  assert.deepEqual(draft.brief.budget,{generations:0,candidates:0,repairs:0,auditions:1,reviews:0,frameSteps:0});
  assert.deepEqual(draft.brief.criteria,{stepsMin:1,stepsMax:1});
  // Only the wording is of interest, so plan while no engine is connected.
  app.mcpClients.delete(serverId);
  const acting=await getBrief({...draft.brief,budget:{generations:1,candidates:1,reviews:0,repairs:0,auditions:1},
    phases:draft.brief.phases.map(p=>p.hand?{...p,hand:'right'}:p)},c).finally(()=>app.mcpClients.set(serverId,client));
  assert.equal(acting.stage,'generate',JSON.stringify(acting));
  const prompts=acting.next.arguments.segments.map(s=>s.text);
  assert.match(prompts[1],/steps forward once.*right hand raised/);
  assert.doesNotMatch(prompts.join(' '),/arm swing|alternating steps/);
  assert([0,2,3].every(i=>prompts[i].includes('feet planted')));
  assert.doesNotMatch(prompts[2],/hand raised/);
  assert(!draft.proposalId && !JSON.stringify(draft).includes('private-'));
  const lead=await preview({...plan,startMs:0,beats:[beats[0],{...beats[1],offsetMs:7},
    {...beats[2],action:'pause',hand:undefined},beats[3]]});
  assert.equal(lead.frames,306);
  assert.equal(lead.beats[1].errorMs,-7);
  assert.equal(lead.brief.phases[3].activity,'idle');
  assert.deepEqual(lead.brief.phases[0],{activity:'idle',seconds:1.2});
  for (const [change,i,reason] of [
    [{cueLayer:0},0,'outside'],[{extra:'field'},0,'duration'],[{beats:[beats[0]]},0,'duration'],
    [{beats:[beats[0],{...beats[1],cueIndex:3}]},1,'outside'],
    [{beats:[beats[0],{...beats[1],text:'private-'}]},1,'outside'],
    [{beats:[beats[0],{...beats[1],hand:'right'}]},1,'outside'],
    [{beats:[beats[0],{...beats[1],action:'dance'}]},1,'outside'],
    [{beats:[beats[0],{...beats[1],offsetMs:-535}]},0,'short'],
    [{beats:[beats[0],beats[0]]},1,'order'],[{beats:[beats[1],beats[0]]},1,'order'],
    [{startMs:1199},0,'short'],[{startMs:1201},0,'outside'],[{endMs:16500},3,'long'],[{endMs:31201},3,'duration'],
    [{startMs:0,beats:Array.from({length:8},(_,k)=>({...beats[0],offsetMs:k*1000}))},0,'duration'],
  ]) {
    const r=await preview({...plan,...change});
    assert.deepEqual([r.ok,r.code,r.beatIndex,r.reason],[false,'rlink.timing',i,reason],JSON.stringify({change,r}));
  }
  assert.equal((await save(1,{preserveLayers:true,suggestion:{...plan,proposalId:sha('forged')}})).ok,false);
  assert.equal((await link.inspect({action:'timeline',track},c,config)).revision,1);
  assert.equal((await save(1,{layers:[layers[0],{ref:cue.ref,atMs:1500,inMs:300,outMs:6000}]})).revision,2);
  const cropped=await preview(plan,2);
  assert.deepEqual([cropped.beatIndex,cropped.reason],[0,'outside']);
  const visible=await preview({...plan,beats:beats.slice(1)},2);
  assert.deepEqual([visible.startMs,visible.endMs,visible.frames],[2700,7200,135]);
  assert.equal((await preview(plan)).revision,1);
});

test('multiple cue anchors use a single rigid shift per layer, stop on impossible timing and publish atomically',async()=>{
  const c=contextFor(fs.mkdtempSync(path.join(root,'many-cues-')));
  const file=path.join(c.workingDir,'hidden.srt');
  fs.writeFileSync(file,'1\n00:00:00,600 --> 00:00:01,200\nnever publish this\n\n2\n00:00:02,000 --> 00:00:02,700\ntwo\n');
  const cue=(await link.asset(file,c,config)).rlink.artifacts[0];
  const a=(await status(complete('b3'.repeat(16)),c)).rlink,b=(await status(complete('b4'.repeat(16),sha('other take')),c)).rlink;
  const ref=a.artifacts[0].ref;
  const layers=[{ref,atMs:50,inMs:100,outMs:1800},{ref:b.artifacts[0].ref,atMs:90},{ref:cue.ref,atMs:100,lane:'cc'}];
  const read=(action,other={})=>link.inspect({track:'anchors',action,...other},c,config);
  const write=(expectedRevision,extra)=>link.inspect({track:'anchors',run:a.run,digest:a.digest,ref,expectedRevision,...extra},c,config,true);
  assert.equal((await write(0,{layers})).revision,1);
  const anchors=[{motionIndex:0,sourceFrame:10,cueIndex:0,edge:'start'},
    {motionIndex:0,sourceFrame:28,cueIndex:0,edge:'end'},
    {motionIndex:1,sourceFrame:30,cueIndex:1,edge:'start'}];
  const params={mode:'anchors',cueLayer:2,anchors};
  const preview=suggestion=>read('suggest',{suggestion});
  const initial=await preview(params);
  assert.equal(initial.ok,true,JSON.stringify(initial));
  assert.deepEqual(initial.shifts.map(r=>[r.motionIndex,r.toMs,r.deltaMs]),[[0,467,417],[1,1100,1010]]);
  assert.deepEqual(initial.anchors.map(r=>[r.frameMs,r.cueMs,r.errorMs]),[[700,700,0],[1300,1300,0],[2100,2100,0]]);
  assert.equal(initial.precision,'cue');
  assert(!JSON.stringify(initial).includes('never publish this'));
  const varied={...params,anchors:anchors.map((r,i)=>i===1?{...r,offsetMs:4}:r)};
  const conflict=await preview(varied);
  assert.equal(conflict.code,'rlink.timing');
  assert.equal(conflict.minimumErrorMs,2);
  assert.equal(conflict.proposalId,undefined);
  assert.equal(conflict.conflicts.length,1);
  assert.equal(conflict.conflicts[0].lock,'none');
  assert.equal(conflict.conflicts[0].minimumFreeErrorMs,2);
  assert.deepEqual(conflict.conflicts[0].points.map(p=>[p.sourceFrame,p.frameMs,p.errorMs,p.outsideTolerance]),
    [[10,702,2,true],[28,1302,-2,true]]);
  const multiple=await preview({...varied,anchors:varied.anchors.concat({...anchors[2],sourceFrame:31})});
  assert.equal(multiple.minimumErrorMs,17);
  assert.deepEqual(multiple.conflicts.map(v=>[v.motionIndex,v.minimumErrorMs,v.points.length]),[[0,2,2],[1,17,2]]);
  assert.equal(multiple.precision,'cue');
  assert.equal((await read('timeline')).revision,1);
  assert(!JSON.stringify(multiple).includes('never publish this'));
  for (const variation of [{mode:'motion'},{toleranceMs:1001},{anchors:[]},{anchors:[anchors[0]]},
    {anchors:[...anchors,anchors[0]]},{anchors:[anchors[1],{...anchors[2],move:'cue'}]},
    {anchors:[anchors[2],{...anchors[0],sourceFrame:0}]},{anchors:Array(25).fill(anchors[0])}])
    assert.equal((await preview({...params,...variation})).ok,false);
  const tolerated={...varied,toleranceMs:2};
  const plan=await preview(tolerated);
  assert.deepEqual(plan.anchors.map(r=>r.errorMs),[2,-2,0]);
  assert.equal(plan.maxErrorMs,2);
  assert.deepEqual(plan.affected,[0,1]);
  const approve=(rev,p)=>write(rev,{preserveLayers:true,suggestion:{...p,proposalId:plan.proposalId}});
  assert.equal((await approve(1,params)).code,'rlink.conflict');
  assert.equal((await read('selected')).revision,1);
  assert.equal((await approve(1,tolerated)).revision,2);
  const saved=await read('timeline');
  assert.equal(saved.suggestion.maxErrorMs,2);
  assert.deepEqual(saved.tracks.map(t=>t.atMs),[469,1100,100]);
  assert.equal(saved.events.length,0);
  assert.equal((await preview(tolerated)).affected.length,0);
  assert.equal((await approve(2,tolerated)).code,'rlink.conflict');
  assert.equal((await write(2,{restoreRevision:1})).revision,3);
  assert.deepEqual((await read('timeline')).tracks.map(t=>t.atMs),[50,90,100]);
  assert.equal((await write(3,{preserveLayers:true,anchor:{...anchors[0],cueLayer:2}})).revision,4);
  const manual=await preview(tolerated);
  assert.equal(manual.code,'rlink.anchor');
  assert.equal(manual.conflicts[0].lock,'manual');
  assert.equal(manual.conflicts[0].deltaMs,0);
  assert.equal(manual.conflicts[0].minimumFreeErrorMs,2);
  assert.equal(manual.minimumErrorMs,4);
  assert.equal((await write(4,{layers:[...layers,{ref:cue.ref,atMs:0,dependsOn:[1]}]})).revision,5);
  const protectedLayer=await preview(params);
  assert.equal(protectedLayer.code,'rlink.dependency');
  assert.equal(protectedLayer.conflicts[0].lock,'dependency');
  assert.equal(protectedLayer.conflicts[0].deltaMs,0);
  assert.equal(protectedLayer.minimumErrorMs,1010);
  assert.equal(protectedLayer.conflicts[0].minimumFreeErrorMs,0);
  const pinned=await preview({...params,toleranceMs:1,anchors:anchors.map((p,i)=>i===2?{...p,offsetMs:-1009}:p)});
  assert.equal(pinned.ok,true);
  assert.deepEqual(pinned.shifts.map(s=>[s.toMs,s.maxErrorMs]),[[467,0],[90,1]]);
  // The exact target of one frame wants to start the clip at -1ms. Zero is
  // the closest feasible start and is valid only with an explicit tolerance.
  const edge={mode:'anchors',cueLayer:2,anchors:[{...anchors[0],offsetMs:-468},{...anchors[1],offsetMs:-467}]};
  const impossible=await preview(edge);
  assert.equal(impossible.code,'rlink.timing');
  assert.equal(impossible.minimumErrorMs,1);
  const fit=await preview({...edge,toleranceMs:1});
  assert.equal(fit.ok,true);
  assert.deepEqual(fit.shifts.map(s=>[s.toMs,s.maxErrorMs]),[[0,1]]);
  assert.deepEqual(fit.anchors.map(a=>a.errorMs),[1,0]);
  assert.equal((await read('align',{anchor:{...edge.anchors[0],cueLayer:2}})).code,'rlink.timing');
  assert.equal((await write(5,{preserveLayers:true,suggestion:{...edge,toleranceMs:1,proposalId:fit.proposalId}})).revision,6);
  assert.deepEqual((await read('timeline')).tracks.map(t=>t.atMs),[0,90,100,0]);
});

test('WAV sound activity uses bounded PCM, rejects isolated clicks and does not infer speech or mix out stereo',async()=>{
  const c=contextFor(fs.mkdtempSync(path.join(root,'pcm-')));
  const file=path.join(c.workingDir,'local-only.wav');
  const register=async data=>{
    fs.writeFileSync(file,data);
    const result=await link.asset(file,c,config);
    assert.equal(result.contentReadByModel,false);
    assert.equal(result.rlink.artifacts[0].sha256,crypto.createHash('sha256').update(data).digest('hex'));
    assert(!JSON.stringify(result).includes('local-only.wav'));
    return result.rlink;
  };
  const pcm=({rate=16000,channels=1,length=2,sound=true}={})=>{
    const n=rate*length, stride=channels*2, data=Buffer.alloc(44+n*stride);
    data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
    data.writeUInt16LE(1,20);data.writeUInt16LE(channels,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*stride,28);
    data.writeUInt16LE(stride,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(n*stride,40);
    if (sound) for (let i=0;i<n;i++) {
      const t=i/rate;
      const active=t>=.2 && t<.4 || t>=.54 && t<.7 || t>=1.4 && t<1.8;
      const v=active?Math.round(9000*Math.sin(2*Math.PI*400*t)):i===rate?24000:i%9-4;
      data.writeInt16LE(v+900,44+i*stride);
      if (channels===2) data.writeInt16LE(-v-900,46+i*stride);
    }
    return data;
  };
  assert.deepEqual((await register(pcm({sound:false}))).timeline.segments,[]);
  const noise=pcm({sound:false});
  for(let i=44;i<noise.length;i+=2) noise.writeInt16LE(6000+(i*991%941),i);
  assert.deepEqual((await register(noise)).timeline.segments,[]);
  const noTone=pcm({sound:false});
  noTone.writeInt16LE(30000,504);
  assert.deepEqual((await register(noTone)).timeline.segments,[]);
  // Long, malformed and unsupported files retain only an opaque asset hash.
  for (const bytes of [pcm({length:121,rate:8000,sound:false}),pcm().subarray(0,45),Buffer.alloc(32)])
    assert.equal((await register(bytes)).timeline,undefined);
  for (const [index,value] of [[0,0],[8,0],[20,3],[22,3],[24,0],[28,0],[32,4],[34,24],[40,0xffffffff]]) {
    const corrupt=pcm();
    if (index===40) corrupt.writeUInt32LE(value,index); else corrupt.writeUInt16LE(value,index);
    assert.equal((await register(corrupt)).timeline,undefined);
  }
  const sound=await register(pcm({rate:44100,channels:2}));
  const expected={unit:'ms',precision:'energy',durationMs:2000,segments:[{startMs:200,endMs:700},{startMs:1400,endMs:1800}]};
  assert.deepEqual(sound.timeline,expected);
  assert.deepEqual((await register(pcm())).timeline,expected);
  const long=await register(pcm({length:120,channels:2,rate:48000}));
  assert.deepEqual(long.timeline,{...expected,durationMs:120000});
  const a=(await status(complete('b5'.repeat(16)),c)).rlink,ref=a.artifacts[0].ref;
  const read=(action,other={})=>link.inspect({track:'energy',action,...other},c,config);
  const save=(expectedRevision,props)=>link.inspect({track:'energy',run:a.run,ref,digest:a.digest,expectedRevision,...props},c,config,true);
  assert.equal((await save(0,{layers:[{ref,atMs:100},{ref:sound.artifacts[0].ref,atMs:0}]})).revision,1);
  const anchors=[{motionIndex:0,sourceFrame:0,cueIndex:0,edge:'start'},{motionIndex:0,sourceFrame:36,cueIndex:1,edge:'start'}];
  const suggestion={mode:'anchors',cueLayer:1,anchors};
  const preview=await read('suggest',{suggestion});
  assert.equal(preview.precision,'energy');
  assert.equal(preview.shifts[0].deltaMs,100);
  assert.equal((await save(1,{preserveLayers:true,suggestion:{...suggestion,proposalId:preview.proposalId}})).revision,2);
  const event=await read('suggest',{suggestion:{cueLayer:1}});
  assert.equal(event.precision,'energy');
  assert.deepEqual(event.items.map(v=>v.event),['sound_start','gesture','sound_pause','sound_start','gesture','sound_end']);
  assert.equal((await save(2,{preserveLayers:true,suggestion:{cueLayer:1,proposalId:event.proposalId}})).revision,3);
  const view=await read('timeline');
  assert.equal(view.tracks[1].precision,'energy');
  assert.equal(view.tracks[1].cueCount,2);
  assert(view.events.every(e=>e.lane==='sound'));
  assert.equal((await save(3,{restoreRevision:1})).revision,4);
  assert.equal((await read('timeline')).events.length,0);
  const manual={...anchors[0],cueLayer:1};
  assert.equal((await read('align',{anchor:manual})).precision,'energy');
  assert.equal((await save(4,{preserveLayers:true,anchor:manual})).revision,5);
  const exported=await read('export');
  assert.equal(exported.ok,true);
  assert(!JSON.stringify(exported).includes('local-only.wav'));
});

test('master-only proof stays isolated from full delivery failure and never restores a preview implicitly',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'recover-')));
  const initial=complete('74'.repeat(16));
  const original=(await status(initial,context)).rlink;
  const scoped=structuredClone(initial);
  scoped.scope=scoped.rlink.scope='masters';
  scoped.code='motion.master_verified';
  scoped.rlink.originDigest=sha('sealed-delivery');
  scoped.rlink.checks.push({name:'master_integrity',status:'passed'},{name:'auxiliary_integrity',status:'not_verified'});
  const call=async value=>{
    response=value;
    return link.call(client,{serverId,toolName:'kimodo_status'},{id:initial.id,scope:'masters'},context);
  };
  assert.equal((await call(initial)).code,'rlink.scope');
  assert.equal((await status(scoped,context)).code,'rlink.scope');
  const proof=await call(scoped);
  assert.equal(proof.rlink.scope,'masters');
  assert.equal((await link.inspect({action:'list'},context,config)).items.find(item=>item.run===proof.rlink.run).scope,'masters');
  assert.notEqual(proof.rlink.run,original.run);
  const library=()=>link.inspect({action:'library'},context,config);
  assert.equal((await library()).items[0].run,original.run);
  assert.equal((await library()).total,1);
  const missing={id:initial.id,ok:true,state:'failed',code:'motion.artifact_changed'};
  assert.equal((await status(missing,context)).rlink.state,'invalid');
  const recovered=(await library()).items[0];
  assert.equal(recovered.run,proof.rlink.run);
  assert.equal(recovered.scope,'masters');
  assert.deepEqual(recovered.previews,[]);
  assert.equal((await call({...missing,scope:'masters'})).rlink.state,'invalid');
  assert.equal((await library()).total,0);
});

function recoveryFixture() {
  const context=contextFor(fs.mkdtempSync(path.join(root,'master-fallback-')));
  const read=args=>link.inspect(args,context,config);
  const write=args=>link.inspect(args,context,config,true);
  const submit=value=>status(value,context);
  const base=complete('c1'.repeat(16),sha('base'));
  const a=base.rlink.artifacts[0];
  const failure={ok:true,id:base.id,state:'failed',code:'motion.artifact_changed'};
  const scoped=structuredClone(base);
  scoped.scope=scoped.rlink.scope='masters';
  scoped.code='motion.master_verified';
  scoped.rlink.originDigest=sha('sealed-delivery');
  scoped.rlink.checks.push({name:'master_integrity',status:'passed'},{name:'auxiliary_integrity',status:'not_verified'});
  const verify=async(value=scoped)=>{
    response=value;
    return (await link.call(client,{serverId,toolName:'kimodo_status'},{id:base.id,scope:'masters'},context)).rlink;
  };
  const patch=complete('c2'.repeat(16),sha('replacement'));
  Object.assign(patch.rlink,{sources:[a.path],sourceHashes:{[a.path]:a.sha256},
    replaceRange:{source:a.path,startFrame:20,endFrame:30,generatedFrames:10,preservedFrames:50}});
  patch.rlink.checks.push({name:'outside_unchanged',status:'passed'});
  const compose=(id,clips,settings={unreal:false})=>{
    const value=complete(id,sha(id));
    let end=0;
    const sourceHashes={};
    const ranges=clips.map(([m,start,stop,blend=0])=>{
      sourceHashes[m.path]=m.sha256;
      const startFrame=end-blend;
      end=startFrame+stop-start;
      return {source:m.path,sourceStart:start,sourceEnd:stop,sourceFps:30,startFrame,endExclusive:end};
    });
    value.rlink.artifacts[0].frames=end;
    Object.assign(value.rlink,{operation:'motion_compose',settings,sources:Object.keys(sourceHashes),sourceHashes,timeline:{ranges}});
    return value;
  };
  const bind=(prev,next)=>({track:'review',expectedRevision:0,planFrom:prev.artifacts[0].ref,
    run:next.run,digest:next.digest,ref:next.artifacts[0].ref});
  return {context,read,write,submit,base,a,failure,verify,patch,compose,bind};
}

test('a failed master check revokes the full receipt until its files are verified again, and aliases cannot be compared or used as a replacement',async()=>{
  const {read,write,submit,base,failure,verify,bind}=recoveryFixture();
  const original=(await submit(base)).rlink;
  const proof=await verify();
  const ref=original.artifacts[0].ref, alias=proof.artifacts[0].ref;
  assert.equal((await read({action:'compare',ref,otherRef:alias})).code,'rlink.candidate');
  assert.equal((await read({action:'rebuild',ref,replacement:alias})).code,'rlink.replacement');
  assert.equal((await write(bind(original,proof))).code,'rlink.replacement');
  await verify({...failure,scope:'masters'});
  assert.equal((await read({action:'library'})).total,0);
  assert.equal((await read({action:'compose',clips:[{ref}]})).ok,false);
  assert.equal((await write({track:'copy',expectedRevision:0,run:original.run,digest:original.digest,ref})).ok,false);
  // The full check hashes the masters too, so it also settles the earlier failure of the master check.
  assert.deepEqual([(await submit(base)).rlink.state,(await read({action:'library'})).total],['done',1]);
});

test('a changed file blocks its receipt, and the same run and selection work again once the engine verifies the original files',async()=>{
  const {context,read,write,submit,base,failure,patch}=recoveryFixture();
  const first=(await submit(base)).rlink, ref=first.artifacts[0].ref;
  const saved=await write({track:'hero',expectedRevision:0,run:first.run,digest:first.digest,ref});
  assert.equal(saved.ok,true,JSON.stringify(saved));
  const broken=await submit(failure);
  assert.deepEqual([broken.ok,broken.code,broken.rlink.state,broken.rlink.artifacts],[false,'rlink.invalid','invalid',[]]);
  assert.match(broken.error,/missing or was changed.*Restore the original files and call kimodo_status with this id.*scope:"masters"/);
  assert.equal((await read({action:'library'})).total,0);
  assert.equal((await read({action:'compose',clips:[{ref}]})).ok,false);
  // Other files are another delivery. A repeated submission was not checked against the disk.
  const other=structuredClone(base);
  other.rlink.artifacts[0].sha256=sha('something else');
  assert.match((await submit(other)).error,/another result than the recorded delivery/);
  response=base;
  const again=await link.call(client,{serverId,toolName:'kimodo_generate'},{},context);
  assert.deepEqual([again.ok,again.rlink.state],[false,'invalid']);
  assert.match(again.error,/A change was seen in this job before/);

  const back=await submit(base);
  assert.deepEqual([back.ok,back.rlink.state,back.rlink.run,back.rlink.digest,back.rlink.artifacts],[true,'done',first.run,first.digest,first.artifacts]);
  const file=JSON.parse(fs.readFileSync(path.join(storeOf(context.workingDir),first.run+'.json'),'utf8'));
  assert.deepEqual([file.state,file.created,file.invalidated],['done',first.created,undefined]);
  const selected=await read({action:'selected',track:'hero'});
  assert.deepEqual([selected.ok,selected.ref,selected.state],[true,ref,'done'],JSON.stringify(selected));
  assert.equal((await read({action:'compose',clips:[{ref}]})).ok,true);
  assert.equal((await submit(patch)).ok,true);

  // An answer that was requested before the damage was seen proves nothing.
  const call=client.callTool;
  let release;
  try {
    client.callTool=()=>new Promise(resolve=>{ release=()=>resolve(structuredClone(base)); });
    const slow=status(base,context);
    while (!release) await new Promise(r=>setTimeout(r,5));
    await new Promise(r=>setTimeout(r,5));
    client.callTool=async()=>structuredClone(failure);
    assert.equal((await submit(failure)).rlink.state,'invalid');
    release();
    assert.equal((await slow).rlink.state,'invalid');
  } finally { client.callTool=call; }
  assert.equal((await submit(base)).rlink.state,'done');
});

test('a failed check of a newer engine fails the quality gate by name and never discards the finished job',async()=>{
  const {context,read,submit,base,a,patch,compose}=recoveryFixture();
  const origin=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  const reason='The right hand holds 40 N and slips at frame 12.\u0007\nTry a tighter grip.';
  const failing=(seed,name,status='failed',operation='motion_compose')=>{
    const value=compose(sha('unfamiliar '+seed).slice(0,32),[[a,0,20]]);
    value.rlink.operation=operation;
    value.rlink.checks.push({name,status,reason});
    return value;
  };
  for (const [seed,name,state,operation] of [['a','grip_strength','failed'],['b','grip_strength','invalid'],['c','seam_sliding','failed'],
      ['d','grip_strength','failed','motion_editor_x']]) {
    const answer=await submit(failing(seed,name,state,operation));
    assert.deepEqual([answer.ok,answer.rlink.state,answer.quality_gate],[true,'done','fail'],seed+JSON.stringify(answer).slice(0,300));
    assert.deepEqual(answer.conflicts,[{kind:name,reason:'The right hand holds 40 N and slips at frame 12. Try a tighter grip.'}]);
  }
  const run=(await submit(failing('a','grip_strength'))).rlink.run;
  const stored=fs.readFileSync(path.join(storeOf(context.workingDir),run+'.json'),'utf8');
  assert(!stored.includes('slips'),'the words of the engine are not stored');
  assert.deepEqual(JSON.parse(stored).conflicts,[{kind:'grip_strength'}]);
  assert.equal((await read({action:'library'})).total,6);
  const {receipt}=await read({action:'inspect',run,query:'motion'});
  assert.deepEqual([receipt.missed,receipt.failedChecks],[undefined,['grip_strength']]);
  // It is never taken over silently as a finished step.
  const plan=await read({action:'rebuild',ref:origin.artifacts[0].ref,replacement:replacement.artifacts[0].ref});
  assert.deepEqual(plan.reused,[]);
  const {constraintWarnings}=await panel('hyperlink-body.js');
  assert.equal(constraintWarnings(JSON.parse(stored)).length,1);

  // Failed proof of the files still ends the receipt, also under a name that is new here.
  for (const name of ['artifact_integrity','texture_integrity','outside_unchanged','editor_asset_reload']) {
    const answer=await submit(failing('stop '+name,name));
    assert.deepEqual([answer.ok,answer.rlink.state],[false,'invalid'],name);
    assert.match(answer.error,new RegExp('reports a failed check: '+name+' \\(The right hand'));
  }
});

test('a take with an unknown failed check is used only when it is named, and the brief says which check failed',()=>controlled(async(c,sent,cache)=>{
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='kimodo_status') cache.set(out.id,out);
    return out;
  };
  const value=keyed(sha('slippery').slice(0,32),{more:[['grip_strength','failed']]});
  cache.set(value.id,value);
  const made=await status(value,c), ref=made.rlink.artifacts.find(a=>a.role==='master').ref;
  assert.deepEqual([made.rlink.state,made.quality_gate],['done','fail']);
  const dry={budget:{generations:0,candidates:0}}, set={actions:[{activity:'walk',seconds:2},{activity:'run',seconds:2}]};
  for (const body of [{activity:'walk',seconds:2},set]) assert(!JSON.stringify(await getBrief({...body,...dry},c)).includes(ref));
  for (const extra of [{},{showAll:true}]) {
    const plan=await getBrief({activity:'general',seconds:2,refs:[ref],...dry,...extra},c);
    const end=await until(plan.briefId,c,undefined,plan);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview']]);
    assert(end.guidance.some(t=>t.includes(' (grip_strength, job '+value.id+')')),JSON.stringify(end.guidance));
    assert.equal(await shows(end),true);
  }
  const pair=await getBrief({...set,refs:[ref],...dry},c), listed=await until(pair.briefId,c,undefined,pair);
  assert.match(listed.guidance[0],/^The walk clip \(grip_strength, job /);
}));

test('an explicit verified master can feed a plan and its separate preview after losing only the auxiliary files',async()=>{
  const {context,read,write,submit,base,a,failure,verify,patch,compose,bind}=recoveryFixture();
  await submit(base);
  const proof=await verify(), replacement=(await submit(patch)).rlink;
  const cut=(await submit(compose('c3'.repeat(16),[[a,20,50]]))).rlink;
  await submit(failure);
  const plan=await write(bind(proof,replacement));
  const task=plan.plan.nodes.find(n=>n.run===cut.run);
  assert.equal(task.state,'ready');
  assert.equal(task.arguments.clips[0].source,replacement.artifacts[0].path);
  const v=complete('c4'.repeat(16));
  const bytes=Buffer.from('registered independent review');
  const preview={path:'motions/'+v.id+'/review.mp4',type:'video',role:'preview',sourceSha256:a.sha256,
    sourceStart:0,sourceEnd:30,sourceFps:30,frameAligned:true,fps:30,frames:30,bytes:bytes.length,sha256:sha(bytes)};
  Object.assign(v.rlink,{operation:'kimodo_review',sources:[a.path],sourceHashes:{[a.path]:a.sha256},artifacts:[preview]});
  v.files=[preview.path];
  const file=path.join(root,'studio',preview.path);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,bytes);
  const item=(await submit(v)).rlink.artifacts[0];
  assert.deepEqual(await link.preview(item,context,config),bytes);
  await verify({...failure,scope:'masters'});
  assert.equal(await link.preview(item,context,config),null);
  assert.equal((await read({action:'plan',planId:plan.plan.id})).plan.state,'stale');
});

test('rebuild and saved plans propagate an indirect hit even when the direct slice misses the edit',async()=>{
  const {read,submit,write,base,a,patch,compose,bind}=recoveryFixture();
  const original=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  const hit=(await submit(compose('c5'.repeat(16),[[a,20,50]]))).rlink;
  const both=(await submit(compose('c6'.repeat(16),[[a,0,20],[hit.artifacts[0],0,20,4]]))).rlink;
  const args=bind(original,replacement);
  const proposed=await read({action:'rebuild',ref:args.planFrom,replacement:args.ref});
  assert.deepEqual(proposed.reused,[]);
  assert.equal(proposed.tasks.find(t=>t.run===hit.run).action,'recompose');
  const blocked=proposed.tasks.find(t=>t.run===both.run);
  assert.equal(blocked.reason,'blocked');
  assert.equal(blocked.arguments,undefined);
  const plan=await write(args);
  assert.equal(plan.plan.nodes.find(n=>n.run===both.run).state,'waiting');
});

test('a matching result ID cannot complete a plan when additional settings changed the motion',async()=>{
  const {read,submit,write,base,a,patch,compose,bind}=recoveryFixture();
  const original=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  await submit(compose('c7'.repeat(16),[[a,20,50]]));
  const {plan}=await write(bind(original,replacement));
  const task=plan.nodes[0];
  assert.equal(task.state,'ready');
  await submit(compose(task.resume.id,[[replacement.artifacts[0],20,50]],
    {unreal:false,expectedFrames:30,repair:true,rootMotion:'inPlace'}));
  const current=(await read({action:'plan',planId:plan.id})).plan;
  assert.equal(current.state,'review');
  assert.equal(current.nodes[0].reason,'unverified');
});

test('catalog annotations follow candidate identity, survive a master-only recovery and do not grant a track selection',async()=>{
  const {read,write,submit,verify,base,failure}=recoveryFixture();
  const profile={startSupport:'right',endSupport:'both',averageSpeedMetresPerSecond:1.3,turnDegrees:10,horizontalPathMetres:2.6};
  const info=base.rlink.artifacts[0];
  info.profile=profile;
  const initial=(await submit(base)).rlink;
  const identical=complete('c8'.repeat(16),info.sha256);
  await submit(identical);
  const ref=initial.artifacts[0].ref;
  const catalog={category:'行走',tags:['Forward','慢走'],favorite:true};
  const args={track:'library',expectedRevision:0,run:initial.run,digest:initial.digest,ref,catalog};
  for (const invalid of [{category:'C:/private'},{tags:['tag','Tag']},{tags:['a\nb']},{tags:['a'.repeat(25)]},
      {tags:Array.from({length:9},(_,i)=>'t'+i)},{tags:['</script>']},{favorite:1},{title:'arbitrary'}])
    assert.equal((await write({...args,catalog:{...catalog,...invalid}})).code,'rlink.range');
  assert.equal((await write({...args,layers:[{ref,atMs:0}]})).ok,false);
  assert.equal((await write({...args,digest:sha('not-this-master')})).code,'rlink.stale');
  const saves=await Promise.all([write(args),write(args)]);
  assert.equal(saves.filter(x=>x.ok).length,1);
  assert.equal(saves.find(x=>!x.ok).code,'rlink.conflict');
  assert.equal((await read({action:'selected',track:'library'})).revision,0);
  const query={action:'library',favorite:true,query:'行走 forward',speedMin:1.2,speedMax:1.4};
  const result=await read(query);
  assert.equal(result.total,1);
  assert.equal(result.items[0].ref,ref);
  assert.equal(result.items[0].catalog.revision,1);
  assert.equal((await read({...query,speedMin:1.35})).total,0);
  assert.equal((await read({...query,speedMin:2})).code,'rlink.range');
  assert.equal((await read({action:'library',speedMin:0})).total,1);
  const proof=await verify();
  await submit(failure);
  const restored=await read({action:'library',query:'慢走'});
  assert.equal(restored.total,1);
  assert.equal(restored.items[0].ref,proof.artifacts[0].ref);
  assert.equal(restored.items[0].catalog.revision,1);
  assert.equal((await write({...args,expectedRevision:1})).ok,false);
  assert.equal((await write({...args,run:proof.run,ref:proof.artifacts[0].ref,digest:proof.digest,expectedRevision:1,
    catalog:{category:'',tags:[],favorite:false}})).catalog.revision,2);
  assert.equal((await read({action:'library',favorite:true})).total,0);
});

test('a shared model batch must bind its own ordered durations and account for every reuse',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'batch-')));
  const value=complete('8c'.repeat(16));
  const a=value.rlink.artifacts[0];
  a.candidate=1;
  const second={...a,candidate:2,frames:30,path:a.path.replace('/01/','/02/'),sha256:sha('two')};
  value.rlink.artifacts.push(second);
  value.files.push(second.path);
  const b=value.rlink.promptBatch={count:2,modelLoads:1,reuses:1,frames:[60,30],maxSeconds:900,untrusted:'private data'};
  const done=await status(value,context);
  assert.equal(done.ok,true);
  const items=(await link.inspect({action:'library'},context,config)).items;
  assert.equal(items.length,2);
  assert.deepEqual(items[0].promptBatch,{count:2,modelLoads:1,reuses:1,frames:[60,30],maxSeconds:900});
  assert(!JSON.stringify(items).includes('private data'));
  b.frames.reverse();
  assert.deepEqual((await status(value,context)).rlink.promptBatch.frames,[60,30]);
  const first=(await status(value,contextFor(fs.mkdtempSync(path.join(root,'batch-first-'))))).rlink;
  assert.deepEqual([first.state,first.promptBatch,first.differs],['done',undefined,['report']]);
});

test('scene violations remain diagnostic and cannot be reused as a passed delivery or claim a different box',async()=>{
  const {read,submit,base,a,patch,compose}=recoveryFixture();
  const origin=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  const spec={mode:'avoid',joint:'pelvis',boxMin:[-1,-1,-1],boxMax:[1,1,1]};
  const result={status:'failed',failedCount:1,unknownCount:0,maxPenetrationMetres:.12,maxContactErrorMetres:null,maxHoverMetres:null};
  const row={...spec,index:1,startFrame:0,endFrame:20,radiusMetres:0,toleranceMetres:.005,measuredFrames:20,missingFrames:0,
    status:'failed',violatedFrames:2,peakFrame:14,penetrationFrame:14,maxPenetrationMetres:.12,maxContactErrorMetres:null,maxHoverMetres:null};
  const item=compose('ce'.repeat(16),[[a,0,20]],{unreal:false,scene:[spec],craft:{types:['everyday']}});
  item.rlink.artifacts[0].scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',...result,constraints:[row],
    repair:{status:'not_requested',requested:false,affectedFrames:0,maxCorrectionMetres:0,before:result,after:result}};
  item.rlink.checks.push({name:'scene_constraints',status:'failed'});
  const answer=(await submit(item)).rlink;
  assert.equal(answer.state,'done');
  assert.equal(answer.delivery,'scene_unmet');
  assert.deepEqual(answer.settings,{unreal:false,scene:[spec]});
  const swept={...row,violatedFrames:0,violatedIntervals:1,peakFraction:.5,penetrationFraction:.5};
  const inspect=change=>app.RuyiMotionEvidence.scene({...item.rlink.artifacts[0].scene,constraints:[{...swept,...change}]},0,20,[spec]);
  assert.deepEqual(inspect({}).constraints[0],swept);
  for (const change of [{violatedIntervals:0},{violatedIntervals:20},{peakFraction:1},{peakFraction:null},
    {peakFrame:19,penetrationFrame:19},{peakFraction:0},{penetrationFraction:.49},{status:'passed'}])
    assert.equal(inspect(change),undefined,JSON.stringify(change));
  const options=await read({action:'rebuild',ref:origin.artifacts[0].ref,replacement:replacement.artifacts[0].ref});
  assert.deepEqual(options.reused,[]);
  assert.equal(options.tasks[0].reason,'delivery_unavailable');
  // The scene check must not hide the missed target that was there first.
  const both=structuredClone(item);
  both.rlink.checks.push({name:'effector_targets',status:'failed'});
  const two=(await status(both,contextFor(fs.mkdtempSync(path.join(root,'two-'))))).rlink;
  assert.deepEqual([two.state,two.delivery,app.RuyiMotionEvidence.missed(two)],['done','targets_unmet',['targets_unmet','scene_unmet']]);
  for (const vary of [v=>{v.rlink.artifacts[0].scene.status='passed';},v=>{v.rlink.settings.scene[0].boxMax=[2,2,2];},
      v=>{v.rlink.artifacts[0].scene.constraints[0].peakFrame=999;},v=>{v.rlink.checks.pop();}]) {
    const changed=structuredClone(item);
    vary(changed);
    const ctx=contextFor(fs.mkdtempSync(path.join(root,'scene-')));
    const told=(await status(changed,ctx)).rlink;
    assert.deepEqual([told.state,told.differs,told.artifacts[0].scene,app.RuyiMotionLibrary.reuseCandidate(told)],['done',['report'],undefined,false]);
  }
});

test('negative analysis is diagnostic evidence, and can never claim a different master or a false pass',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'analyze-')));
  const [source]=(await status(complete('75'.repeat(16)),context)).rlink.artifacts;
  const job=complete('76'.repeat(16)), file='jobs/'+job.id+'/analysis.json';
  const profile={startSupport:'right',endSupport:'both',averageSpeedMetresPerSecond:1.3,turnDegrees:-90,horizontalPathMetres:2.56};
  const analysis={schema:'ruyi.motion.analysis.v1',frames:60,sourceStart:0,sourceEnd:60,joints:77,fps:30,skeleton:'somaskel77',
    contactSource:'fk_velocity_height',metrics:{maxContactDriftMetres:.09,driftWindow:[24,57]},profile,status:'failed',
    targets:[],limits:{maxContactDriftMetres:.01},issues:[{metric:'maxContactDriftMetres',value:.09,limit:.01,frames:[24,57],action:'review_support'}]};
  job.files=[file];
  Object.assign(job.rlink,{operation:'motion_analyze',sources:[source.path],sourceHashes:{[source.path]:source.sha256},analysis,
    artifacts:[{type:'report',role:'metadata',sha256:sha('analysis'),path:file,bytes:128,sourceSha256:source.sha256}]});
  job.rlink.checks.push({name:'analysis_limits',status:'failed'});
  const result=await status(job,context);
  assert.equal(result.rlink.state,'done');
  const list=await link.inspect({action:'library',startSupport:'right',endSupport:'both'},context,config);
  assert.equal(list.total,1);
  assert.deepEqual(list.items[0].profile,profile);
  assert.equal(list.items[0].analysis.status,'failed');
  assert.deepEqual(list.items[0].analysis.issues[0].frames,[24,57]);
  analysis.status='passed';
  assert.equal((await status(job,context)).rlink.analysis.status,'failed');
  assert.equal((await link.inspect({action:'library'},context,config)).items[0].analysis.status,'failed');
  const first=(await status(job,contextFor(fs.mkdtempSync(path.join(root,'analyze-first-'))))).rlink;
  assert.deepEqual([first.state,first.analysis,first.differs],['done',undefined,['report']],'a false pass is never shown');
  job.rlink.artifacts[0].sourceSha256=sha('another take');
  assert.equal((await status(job,contextFor(fs.mkdtempSync(path.join(root,'analyze-other-'))))).rlink.state,'invalid');
});

test('audition preserves feasibility before scores, binds each source and rejects a forged recommendation',async()=>{
  const a=complete(sha('aud:a').slice(0,32),sha('aa')),b=complete(sha('aud:b').slice(0,32),sha('bb'));
  const refs=[];
  for (const master of [a,b]) refs.push((await status(master)).rlink.artifacts[0].ref);
  const masters=[a,b].map(s=>s.rlink.artifacts[0]);
  const body={schema:'ruyi.motion.audition.v1',status:'passed',count:2,briefId:sha('brief'),
    eligibleCount:1,recommendedIndex:2,reviewRequired:true,candidates:[
      {index:2,sha256:masters[1].sha256,frames:60,fps:30,joints:77,status:'passed',eligible:true,
        checks:{space:'passed'},score:38,issueCount:0,issues:[],metrics:{spaceMaxPenetrationMetres:0}},
      {index:1,sha256:masters[0].sha256,frames:60,fps:30,joints:77,status:'failed',eligible:false,
        checks:{space:'failed'},score:99,issueCount:1,issues:[{metric:'spacePenetrationMetres',joint:'body',
          action:'review_space_collision',value:.02,limit:0,frames:[20,22]}],metrics:{spaceMaxPenetrationMetres:.02}}]};
  let count=0;
  const run=async mutate=>{
    const v=structuredClone(body),id=sha('aud:job'+(++count)).slice(0,32);
    mutate(v);
    const file='jobs/'+id+'/audition.json';
    return status({ok:true,id,state:'done',files:[file],rlink:{schema,profile:'motion',operation:'motion_audition',
      checks:[{name:'artifact_integrity',status:'passed'},{name:'audition_constraints',status:v.status}],
      sources:masters.map(m=>m.path),sourceHashes:Object.fromEntries(masters.map(m=>[m.path,m.sha256])),
      artifacts:[{type:'motion.audition',role:'metadata',bytes:333,path:file,sha256:sha('report')}],audition:v}});
  };
  const good=await run(()=>{});
  assert.equal(good.rlink.state,'done');
  const inspected=await link.inspect({action:'inspect',run:good.rlink.run},ctx,config);
  assert.deepEqual(inspected.receipt.audition.candidates.map(x=>x.ref),refs.reverse());
  const short=await link.inspect({action:'inspect',run:good.rlink.run,query:'motion'},ctx,config);
  assert.equal(short.receipt.summaryOnly,true);
  assert.equal(short.receipt.audition.recommendedIndex,2);
  assert.equal(short.receipt.audition.shortlist[0].ref,refs[0]);
  assert.equal(short.receipt.audition.shortlist[1].issues[0].value,.02);
  assert.equal(short.receipt.artifacts,undefined);
  assert.equal(short.receipt.sources,undefined);
  assert.equal(short.receipt.reviewRequired,true);
  for (const query of ['motion:foo','motion:','motion:leftWristSwing,leftWristSwing','motion:..'])
    assert.equal((await link.inspect({action:'inspect',run:good.rlink.run,query},ctx,config)).ok,false);
  const {measurements}=await link.inspect({action:'capabilities',query:'motion'},ctx,config);
  assert.equal(measurements.jointMetrics.length,40);
  assert(measurements.jointMetrics.includes('upperSpineTwist'));
  // Another file is another job. A report that this host cannot follow is no evidence, and the job stays done.
  assert.equal((await run(x=>x.candidates[0].sha256=sha('swapped'))).rlink.state,'invalid');
  for (const change of [x=>x.candidates[1].index=2,x=>x.candidates[1].eligible=true,x=>x.candidates[0].checks.space='inconclusive',
    x=>x.candidates[1].issues[0].frames=[59,61],x=>x.candidates[1].issues[0].action='read_private_data']) {
    const {rlink}=await run(change);
    assert.deepEqual([rlink.state,rlink.audition,rlink.differs,rlink.quality_gate],['done',undefined,['report'],'not_evaluated']);
  }
  // A forged pick is not taken over, a failed take never becomes the recommended one.
  const forged=(await run(x=>x.recommendedIndex=1)).rlink;
  assert.deepEqual([forged.state,forged.audition.recommendedIndex,forged.differs,forged.quality_gate],['done',null,['recommendation'],'not_evaluated']);
  assert.deepEqual((await run(x=>x.candidates.reverse())).rlink.differs,['order']);
});

const timeCurve=()=>({startFrame:0,endFrame:60,keys:[{frame:15,sourceFrame:16},
  {frame:25,sourceFrame:27.5},{frame:30,sourceFrame:27.5},{frame:45,sourceFrame:45}]});
function timeReport(spec,regression=false) {
  const before={maxRootStepMetres:.06,maxRootAcceleration:5,maxHorizontalAcceleration:5,peakRotationDegrees:12,
    maxContactStepMetres:.01,maxContactDriftMetres:.04,maxContactPathMetres:.1,maxPenetrationMetres:.002,
    contactPairs:38,doubleSupportFrames:9,contactStatus:'estimated'};
  return {schema:'ruyi.motion.time-map.v1',interpolation:'monotone_cubic',...app.RuyiMotionTiming.curve(spec,60),
    maxRootOffsetMetres:.2,before,trial:{...before,maxPenetrationMetres:regression ? .003 : .002},
    lostSupportFrames:0,lostSupportRuns:0,status:regression?'reverted':'applied',
    reason:regression?'regression':'accepted',regressions:regression?['maxPenetrationMetres']:[]};
}

test('timing validation checks interpolated rate, guard coverage, contact loss and measured regressions',()=>{
  const {curve,report}=app.RuyiMotionTiming;
  const spec=timeCurve(),keys=spec.keys,shape=curve(spec,60);
  assert.equal(shape.holdFrames,6);
  assert.equal(shape.minRate,0);
  assert(shape.maxRate>1 && shape.maxRate<=2);
  const read=(change={},fallback=false)=>report({...timeReport(spec,fallback),...change},spec,60);
  const normal=read();
  assert.equal(normal.status,'applied');
  assert.equal(read({},true).status,'reverted');
  assert.equal(curve(spec,59),undefined);
  for (const edit of [{startFrame:-1},{endFrame:4},{keys:[]},{keys:[keys[0],keys[0]]},
    {keys:[{frame:59,sourceFrame:55}]},{keys:[{frame:1,sourceFrame:0}]},
    {keys:[{frame:20,sourceFrame:20}]},{keys:[{frame:25.5,sourceFrame:25}]},
    {keys:[{frame:22,sourceFrame:27},{frame:25,sourceFrame:25}]},
    {keys:[{frame:20,sourceFrame:39}]},{keys:[{frame:2,sourceFrame:2.5,text:'extra'}]},
    {keys:[{frame:19,sourceFrame:NaN}]},{keys:Array(17).fill(keys[0])}]) assert.equal(curve({...spec,...edit}),undefined);
  for (const change of [{holdFrames:5},{guardStartFrame:5},{guardEndFrame:53},{status:'reverted'},{reason:'regression'},
    {minRate:-.01},{maxRate:1},{maxShiftFrames:0},{lostSupportRuns:1},{lostSupportFrames:1},
    {regressions:['maxRootAcceleration']},{note:'hidden'},
    {trial:{...normal.before,contactStatus:'sparse'}},{before:{...normal.before,maxContactDriftMetres:null}},
    {trial:{...normal.before,maxRootAcceleration:6}},{before:{...normal.before,contactPairs:60}}])
    assert.equal(read(change),undefined,JSON.stringify(change));
  assert.equal(read({lostSupportRuns:1,regressions:['maxPenetrationMetres','lostSupportRuns']},true).status,'reverted');
  assert.equal(read({trial:{...normal.before,contactStatus:'sparse'},reason:'missing_evidence',status:'reverted'}).status,'reverted');
});

test('an optional stop timing suggestion is bounded by the original take, blockers and measured brake',()=>{
  const phase={index:1,startFrame:120,endFrame:180,checks:{},status:'measured',intent:{activity:'stop',status:'conflict',
    score:5,signals:{startSpeedMetresPerSecond:4,endSpeedMetresPerSecond:1.2,brakingFraction:.7}}};
  const c={phases:[phase,{index:2,startFrame:180,endFrame:300,status:'passed'}],checks:{phases:'passed'},
    status:'passed',frames:300,fps:30,joints:77,sha256:sha('timing advice')};
  const auth={startFrame:120,endFrame:240,maxRootOffsetMetres:.25};
  const id={schema:'ruyi.motion.time-map-suggestion.v1',reviewRequired:true,advisoryOnly:true,sourceSha256:c.sha256,
    authorization:auth,phaseIndex:1,trialCount:1,rechecked:true};
  const value={...id,status:'proposed',reason:'improved_stop',timeMap:{"startFrame":120,"endFrame":240,"keys":[{"frame":131,"sourceFrame":131},{"frame":132,"sourceFrame":132},{"frame":138,"sourceFrame":138.52083},{"frame":144,"sourceFrame":144.66667},{"frame":150,"sourceFrame":151.0625},{"frame":156,"sourceFrame":157.83333},{"frame":162,"sourceFrame":165.10417},{"frame":168,"sourceFrame":173},{"frame":176,"sourceFrame":178.5},{"frame":181,"sourceFrame":178.5},{"frame":204,"sourceFrame":204}]},
    holdFrames:6,holdSourceFrame:178.5,
    before:{status:'conflict',score:5,endSpeedMetresPerSecond:1.2,brakingFraction:.7},
    after:{status:'supported',score:78,endSpeedMetresPerSecond:.45,brakingFraction:.88},
    maxRootOffsetMetres:.21,trialStatus:'passed',phaseIntentStatus:'supported'};
  const validate=(v,candidate=c)=>app.RuyiMotionTiming.suggestion(v,{count:1,candidates:[candidate]},app.RuyiMotionEvidence.sameSettings);
  assert.deepEqual(validate(value),value);
  const no={...id,status:'unavailable',reason:'constraints_unmet'};
  assert.deepEqual(validate(no),no);
  assert(!validate({...no,timeMap:timeCurve()}));
  assert(!validate({...no,rechecked:false}));
  for (const change of [{advisoryOnly:false},{sourceSha256:sha('other')},{reviewRequired:false},{phaseIndex:2},
    {trialCount:7},{authorization:{...auth,endFrame:29}},{holdFrames:7},{holdSourceFrame:177.5},
    {phaseIntentStatus:'conflict'},{maxRootOffsetMetres:.26},{before:{...value.before,score:0}},
    {after:{...value.after,brakingFraction:.6}},{after:{...value.after,endSpeedMetresPerSecond:1.1}},
    {trialStatus:'measured'},{rechecked:false},{notes:'private'}]) assert(!validate({...value,...change}),JSON.stringify(change));
  for (const change of [{frames:601},{joints:34},{checks:{space:'failed'}},
    {phases:[phase,{...c.phases[1],gesture:{status:'conflict'}}]}]) assert(!validate(value,{...c,...change}));
});

test('phase evidence binds windows, contact events, scores and every approved threshold',()=>{
  const {RuyiMotionPolicy:p,RuyiMotionPhases:ph,RuyiMotionAssessment:a}=app;
  const first={startFrame:0,endFrame:30,intent:'walk',criteria:{forwardMinFraction:.5,stepsMin:1,riseMinMetres:-0}};
  const second={endFrame:63,startFrame:30,criteria:{turnMaxDegrees:-45.2},intent:'turn'};
  assert.equal(ph.digest([first,second]),'011e56360faf57abaa03ce15663f5abbdcc293f3048b001e67ed5cabab787657');
  assert.equal(ph.digest([{...second,endFrame:0}]),ph.digest([{...second,endFrame:-0}]));
  for (const rules of [{stepsMin:1.2},{stepsMax:9601},{stepsMin:4,stepsMax:2}]) assert.equal(p.criteria(rules),false);
  assert.equal(p.criteria({stepsMin:0,stepsMax:0}),true);
  const plan=[{startFrame:0,endFrame:30,criteria:{stepsMin:1}},{startFrame:30,endFrame:63,criteria:{turnMaxDegrees:-45.2}}];
  const source='jobs/'+sha('phases').slice(0,32)+'/01/motion.npz',digest=sha('phases-a');
  const phases=plan.map(({startFrame,endFrame},i)=>({index:i+1,startFrame,endFrame,status:'passed',
    checks:{criteria:'passed'},metrics:i?{turnDegrees:-80}:{steps:1,stepFrames:[12],stepSupportStatus:'estimated'},
    issues:[],issueCount:0}));
  const base={schema:'ruyi.motion.audition.v1',status:'passed',count:1,phaseCount:2,phasesSha256:ph.digest(plan),
    eligibleCount:1,recommendedIndex:1,reviewRequired:true,candidates:[{index:1,sha256:digest,frames:63,fps:30,
      joints:77,status:'passed',eligible:true,checks:{phases:'passed'},score:78,issueCount:0,issues:[],metrics:{},phases}]};
  const read=(edit=()=>{})=>{
    const v=structuredClone(base);
    edit(v.candidates[0].phases,v.candidates[0],v);
    return a.audition({sources:[source],sourceHashes:{[source]:digest},audition:v},{},app.RuyiMotionEvidence.sameSettings);
  };
  assert.equal(ph.matches(read(),plan),true);
  assert.equal(ph.matches(read(r=>r[1].metrics.turnDegrees=45),plan),false);
  assert.equal(ph.matches(read(),[plan[0],{...plan[1],endFrame:64}]),false);
  for (const edit of [r=>r[1].startFrame--,r=>r[0].metrics.stepFrames=[0],r=>r[0].metrics.stepFrames=[30],
    r=>r[0].metrics.stepSupportStatus='sparse',r=>r[0].metrics.steps=0,r=>r[0].metrics.steps=null,
    r=>r[1].checks.criteria='failed',r=>r[1].status='failed',r=>r.pop(),(r,c)=>c.checks.phases='measured',
    (r,c)=>c.phaseIntentStatus='supported',(r,c,v)=>v.phaseCount=3,(r,c,v)=>delete v.phasesSha256])
    assert.equal(read(edit),undefined);
  const marked={steps:1,stepFrames:[30],stepSupportStatus:'estimated',stepContext:'source_2off_2on_v1'};
  assert.equal(ph.steps(marked,30,63,63),true);
  assert.equal(ph.steps(marked,0,30,63),false);
  assert.equal(ph.steps(marked,0,63,null),false);
  assert.equal(ph.steps({...marked,stepFrames:[62]},30,63,63),false);
});

test('largest phase grid remains readable after compact publication and a second verification',async()=>{
  const id=sha('grid').slice(0,32),file='jobs/'+id+'/audition.json';
  const sources=Array.from({length:12},(_,i)=>'jobs/'+sha('long'+i).slice(0,32)+'/01/motion.npz');
  const sourceHashes=Object.fromEntries(sources.map(s=>[s,sha(s)]));
  const plan=[{startFrame:0,endFrame:480,criteria:{stepsMin:1}},{startFrame:480,endFrame:960,criteria:{stepsMin:1}}];
  const candidates=sources.map((s,i)=>({index:i+1,sha256:sourceHashes[s],frames:960,fps:30,joints:77,
    status:'passed',eligible:true,checks:{phases:'passed'},score:82,issueCount:0,issues:[],metrics:{},
    phases:plan.map(({startFrame,endFrame},j)=>({index:j+1,startFrame,endFrame,status:'passed',checks:{criteria:'passed'},
      metrics:{steps:12,stepFrames:Array.from({length:12},(_,k)=>startFrame+12+k*30),stepSupportStatus:'estimated'},
      issues:[],issueCount:0}))}));
  const audition={schema:'ruyi.motion.audition.v1',status:'passed',count:12,phaseCount:2,
    phasesSha256:app.RuyiMotionPhases.digest(plan),eligibleCount:12,recommendedIndex:1,reviewRequired:true,candidates};
  const response={ok:true,id,state:'done',files:[file],rlink:{schema,profile:'motion',operation:'motion_audition',
    checks:[{name:'artifact_integrity',status:'passed'},{name:'audition_constraints',status:'passed'}],sources,sourceHashes,
    artifacts:[{type:'motion.audition',role:'metadata',bytes:333,path:file,sha256:sha('grid-report')}],audition}};
  for (let round=0;round<2;round++) {
    const result=await status(response);
    assert.equal(result.rlink.state,'done');
    const detail=await link.inspect({action:'inspect',run:result.rlink.run},ctx,config);
    assert.equal(detail.receipt.audition.candidates[11].phases[1].metrics.stepFrames[11],822);
  }
});

test('body checks require support, compatible ranges, unambiguous metrics and honest rankings',async()=>{
  const {RuyiMotionPolicy:p,RuyiMotionAssessment:q}=loadServerInternals(['RuyiMotionPolicy','RuyiMotionAssessment']);
  const policy={activity:'turn',style:'neutral',limits:[{metric:'shoulderPelvisYaw',kind:'hard',maxDegrees:30}]};
  assert.equal(p.biomechanics(policy),true);
  for (const extra of [{weight:2},{minDegrees:45},{metric:'unknown'},{maxDegrees:181},{maxDegrees:NaN}])
    assert.equal(p.biomechanics({...policy,limits:[{...policy.limits[0],...extra}]}),false);
  const row={joint:'body',mode:'avoid',boxMin:[0,0,0],boxMax:[1,1,1],radiusMetres:.05};
  assert.equal(p.space([row]),true);
  assert.equal(p.space([{...row,boxMin:row.boxMax}]),false);
  assert.equal(p.criteria({grip:{distanceMetres:.4,toleranceMetres:.02},riseMinMetres:.2}),true);
  assert.equal(p.criteria({turnMinDegrees:80,turnMaxDegrees:10}),false);
  const bi={schema:'ruyi.motion.biomechanics.v1',status:'measured',activity:'walk',style:'neutral',
    sourceStart:0,sourceEnd:60,score:90,eligible:true,hardFailures:0,unknownCount:0,softWarnings:0,highlights:[],
    support:{source:'fk_velocity_height',status:'estimated',leftFraction:.5,rightFraction:.5,doubleFraction:0,airFraction:0,transitions:2}};
  assert.deepEqual(q.biomechanics(bi,0,60,30),bi);
  assert.equal(q.biomechanics({...bi,support:{...bi.support,airFraction:.5}},0,60,30),undefined);
  assert.equal(q.biomechanics(bi,1,61,30),undefined);
  const r=complete(sha('rank').slice(0,32));
  Object.assign(r.rlink.artifacts[0],{candidate:1,biomechanics:bi});
  r.rlink.ranking=[{rank:1,candidate:1,score:90,eligible:true,status:'measured'}];
  const ranked=await status(r);
  assert.equal(ranked.rlink.state,'done');
  assert.deepEqual((await link.inspect({action:'library',run:ranked.rlink.run},ctx,config)).items[0].ranking,r.rlink.ranking[0]);
  // The same files with another score are still the same job.
  r.rlink.ranking[0].score=100;
  assert.equal((await status(r)).rlink.state,'done');
  Object.assign(r,{id:sha('rank again').slice(0,32)});
  r.files=r.rlink.artifacts.map(a=>a.path=a.path.replace(/[a-f0-9]{32}/,r.id));
  const scored=await status(r);
  assert.deepEqual([scored.rlink.state,scored.rlink.differs,scored.rlink.ranking[0].score],['done',['score'],90]);
});

test('portable timelines rebind verified local files, never import capabilities or auto-pick ambiguous candidates',async()=>{
  const left=contextFor(fs.mkdtempSync(path.join(root,'left-'))),right=contextFor(fs.mkdtempSync(path.join(root,'right-')));
  const read=(context,action,args={})=>link.inspect({action,track:'take',...args},context,config);
  const write=(context,args)=>link.inspect({track:'take',expectedRevision:0,...args},context,config,true);
  const clip=async (context,id)=> (await status(complete(id.repeat(16),sha('identical bytes')),context)).rlink;
  async function captions(context,name) {
    const file=path.join(context.workingDir,name+'.srt');
    fs.writeFileSync(file,'1\n00:00:00,600 --> 00:00:01,200\nunshared dialogue');
    return (await link.asset(file,context,config)).rlink.artifacts[0].ref;
  }
  const source=await clip(left,'a1'), old=source.artifacts[0].ref, sub=await captions(left,'hidden');
  const choose={ref:old,run:source.run,digest:source.digest};
  assert.equal((await write(left,{...choose,layers:[{ref:old,atMs:0},{ref:sub,lane:'cc',atMs:0},{event:'beat',atMs:800}]})).revision,1);
  const anchor={motionIndex:0,sourceFrame:1,cueLayer:1,cueIndex:0,edge:'start'};
  assert.equal((await write(left,{...choose,preserveLayers:true,expectedRevision:1,anchor})).revision,2);
  const manifest=JSON.parse(JSON.stringify((await read(left,'export')).manifest));
  assert.equal(manifest.schema,'ruyi.hyperlink.selection.v1');
  assert.equal(manifest.assets.length,2);
  assert(!/unshared|hidden|rlink:|identity|token|grant|credential|projectId|[A-Z]:[\\\/]/.test(JSON.stringify(manifest)));
  const preview=bindings=>read(right,'rebind',{manifest,bindings});
  const missing=await preview();
  assert.equal(missing.ready,false);
  assert(missing.items.every(a=>a.state==='missing'));
  const match=await clip(right,'a2');
  const cap=await captions(right,'renamed');
  const single=await preview();
  assert.equal(single.ready,true);
  assert.equal(single.selection.ref,match.artifacts[0].ref);
  await clip(right,'a3');
  const ambiguous=await preview();
  assert.equal(ambiguous.ready,false);
  assert.equal(ambiguous.items[0].state,'ambiguous');
  assert.equal((await write(right,{...single.selection,manifest})).code,'rlink.binding');
  assert.equal((await preview({a1:old})).code,'rlink.binding');
  const bindings={a1:single.selection.ref};
  assert.equal((await preview(bindings)).ready,true);
  const bad={...manifest,checksum:'0'.repeat(64)};
  assert.equal((await read(right,'rebind',{manifest:bad})).code,'rlink.manifest');
  const encode=v=>Array.isArray(v)?'['+v.map(encode).join(',')+']':v && typeof v==='object'?
    '{'+Object.keys(v).sort().map(key=>JSON.stringify(key)+':'+encode(v[key])).join(',')+'}':JSON.stringify(v);
  for (const change of [v=>{v.grant=true;},v=>{v.assets[0].studioPath='../outside';},v=>{v.layers[0].ref=old;},
    v=>{v.layers[1].dependsOn=[1];},v=>{v.assets[0].key='__proto__';},v=>{v.anchor.sourceFrame=4;}]) {
    const f=structuredClone(manifest);
    delete f.checksum;
    change(f);
    f.checksum=sha(encode(f));
    assert.equal((await write(right,{...single.selection,manifest:f,bindings})).ok,false);
  }
  const imported=await write(right,{...single.selection,manifest,bindings});
  assert.equal(imported.revision,1,JSON.stringify(imported));
  const timeline=await read(right,'timeline');
  assert.equal(timeline.tracks[0].atMs,567);
  assert.equal(timeline.anchor.cueRef,cap);
  assert.equal(timeline.anchor.motionRef,match.artifacts[0].ref);
  assert.equal(timeline.events[0].event,'beat');
  assert.equal((await read(left,'selected')).revision,2);
  assert.equal((await write(right,{...single.selection,manifest,bindings})).code,'rlink.conflict');
  assert.equal((await link.inspect({action:'rebind',manifest},right,{...config,privacyModeV1:'strict'})).code,'rlink.disabled');
});

test('a warm project index rechecks identities, replaced bytes, damage, hard links and deletion',async()=>{
  const cwd=fs.mkdtempSync(path.join(root,'index-')),context=contextFor(cwd);
  const v=complete('77'.repeat(16));
  const {run}=(await status(v,context)).rlink;
  const list=async(c=context)=>link.inspect({action:'library'},c,c.config);
  const file=path.join(storeOf(cwd),run+'.json');
  const contents=fs.readFileSync(file,'utf8');
  assert.equal((await list()).total,1);
  const now=Date.now;
  let opens=0;
  try {
    Date.now=()=>now()+6000;
    await stubbed('open',(original,name,...rest)=>{
      if (name===file) opens++;
      return original(name,...rest);
    },async()=>{
      assert.equal((await list()).total,1);
      const warm=opens;
      assert.equal((await list()).total,1);
      assert.equal(opens,warm,'stable entries avoid opening the file again');
    });
  } finally {Date.now=now;}
  assert.equal((await list({...context,session:{...context.session,mcpServers:[]}})).total,0);
  const swapped=path.join(storeOf(cwd),'swap.tmp');
  const replacement=contents.replace(/("state"\s*:\s*)"done"/,'$1"lost"');
  assert.equal(JSON.parse(replacement).state,'lost');
  fs.writeFileSync(swapped,replacement);
  assert.equal(fs.statSync(swapped).size,fs.statSync(file).size);
  fs.renameSync(swapped,file);
  assert.equal((await list()).total,0);
  for (let n=0;n<8;n++) {
    fs.writeFileSync(file,contents);
    assert.equal((await list()).total,1);
    fs.writeFileSync(file,replacement);
    assert.equal((await list()).total,0);
  }
  fs.writeFileSync(file,contents);
  fs.linkSync(file,swapped);
  assert.equal((await list()).unreadable,1);
  fs.unlinkSync(swapped);
  assert.equal((await list()).total,1);
  fs.writeFileSync(file,'{');
  assert.equal((await list()).unreadable,1);
  fs.unlinkSync(file);
  assert.equal((await list()).total,0);
});

test('timeline, subtitle and source scope enforce permissions and exclude arbitrary text',async()=>{
  const register=async(name,text)=>{
    const file=path.join(project,name);
    fs.writeFileSync(file,text);
    return link.asset(file,ctx,config);
  };
  const sub=await register('x.srt','1\n00:00:00,500 --> 00:00:00,900\ninternal transcript');
  assert.equal(sub.ok,true);
  assert.equal((await register('y.srt','00:00:00,500-->00:00:00,900')).ok,false);
  const preview=await register('test.mp4','mock media');
  const [a,b]=[sub,preview].map(x=>x.rlink.artifacts[0].ref);
  const save={run:sub.rlink.run,digest:sub.rlink.digest,track:'sub',expectedRevision:0,
    layers:[{ref:a,atMs:100},{ref:b,atMs:100,inMs:100,outMs:1000,dependsOn:[0]},{event:'beat',atMs:950}]};
  const invalid=await link.inspect({...save,layers:[...save.layers,{event:'beat',atMs:999,dependsOn:[5]}]},ctx,config,true);
  assert.equal(invalid.ok,false);
  assert.equal((await link.inspect(save,ctx,config,true)).ref,a);
  const q={action:'timeline',track:'sub',startMs:550,endMs:1000};
  const tl=await link.inspect(q,ctx,config);
  assert.equal(tl.tracks[0].cues[0].startMs,600);
  // The suggested read covers only the visible source slice; adaptive would scan the whole file.
  assert.deepEqual(tl.tracks[1].file_read,{as:'image',videoMode:'window',startSeconds:0.55,intervalSeconds:0.25,frameCount:2});
  assert.deepEqual(tl.tracks[1].priorityRanges,[{startMs:850,endMs:1000}]);
  assert(!JSON.stringify(tl).includes('internal transcript'));
  for(const scope of [{...ctx,workingDir:other},{...ctx,config:{...config,privacyModeV1:'strict'}}])
    assert.equal((await link.inspect(q,scope,scope.config)).ok,false);
  // A short slice of a long registered clip: read a window at its source time, never the whole file.
  const longCut={run:preview.rlink.run,digest:preview.rlink.digest,track:'cut',expectedRevision:0,
    layers:[{ref:b,atMs:0,inMs:60000,outMs:63600}]};
  assert.equal((await link.inspect(longCut,ctx,config,true)).ok,true);
  const cut=(await link.inspect({action:'timeline',track:'cut'},ctx,config)).tracks[0];
  assert.deepEqual(cut.sourceWindowMs,[60000,63600]);
  assert.deepEqual(cut.file_read,{as:'image',videoMode:'window',startSeconds:60,intervalSeconds:0.45,frameCount:8});
  // Every container MediaInspection reads can be registered, including M4V.
  const m4v=await register('take.m4v','mock media');
  assert.equal(m4v.ok,true,JSON.stringify(m4v));
  assert.equal(m4v.rlink.artifacts[0].type,'video');
});

const getBrief=(brief,context=ctx,prompt)=>link.inspect({action:'brief',brief,prompt},context,context.config);
const runner=(plan,context=ctx,extra={})=>link.call(client,{serverId,toolName:plan.next.tool},
  {...plan.next.arguments,...extra},context);
const motionCue=(activity='walk',status='supported')=>({
  activity,status,score:status==='supported'?90:status==='conflict'?5:null,
  signals:{startSpeedMetresPerSecond:1.4,middleSpeedMetresPerSecond:1.4,endSpeedMetresPerSecond:1.4,
    brakingFraction:0,apexMetres:.01,sidewaysFraction:.05,absTurnDegrees:3,footLiftMetres:.04,
    stepAlternations:4,supportStatus:'estimated',doubleSupportFraction:.2},
  reasons:[status==='supported'?'alternating_steps':'still_moving']
});
async function controlled(work) {
  const tools=client.tools,call=client.callTool, sent=[];
  const statusById=new Map();
  try {
    const scoped=contextFor(fs.mkdtempSync(path.join(root,'controlled-')));
    client.tools=['kimodo_generate','motion_audition','motion_compose','kimodo_review','kimodo_status'].map(name=>({
      name,inputSchema:{type:'object',properties:{expectedSources:{type:'object'},idempotencyKey:{type:'string'},device:{enum:['cpu','auto']}}}}));
    const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
    fields.criteria={properties:{stepsMin:{},stepsMax:{}}};
    fields.phases={items:{properties:{startFrame:{},endFrame:{},gesture:{enum:['wave','look-up']},
      hand:{enum:['left','right']},criteria:fields.criteria}}};
    client.callTool=async(name,args)=>{
      sent.push({name,args});
      if (name==='kimodo_status') return statusById.get(args.id)||response;
      const id=sha(schema+'/motion/'+args.idempotencyKey).slice(0,32);
      if (name==='motion_audition') {
        const file='jobs/'+id+'/audition.json';
        const candidates=args.motions.map((path,i)=>({index:i+1,sha256:args.expectedSources[path],frames:60,fps:30,joints:77,
          status:'passed',eligible:true,score:90-i,checks:{criteria:'passed',biomechanics:'measured'},
          issueCount:0,issues:[],metrics:{maxRootAcceleration:5}}));
        const audition={schema:'ruyi.motion.audition.v1',reviewRequired:true,status:'passed',briefId:args.briefId,
          count:candidates.length,eligibleCount:candidates.length,recommendedIndex:1,candidates};
        const pin=args.criteria?.pinTargets, sources=args.motions.slice();
        if (pin) {
          for (const item of candidates) item.metrics.pinTargets=pin.keys.map(k=>({
            status:'passed',distanceMetres:0,rotationDegrees:k.type==='fullbody'?0:null,
            velocityGapMetresPerSecond:k.join?0:null,
            angularGapDegreesPerSecond:k.type==='fullbody'&&k.join?0:null,reason:null}));
          if (!sources.includes(pin.source)) sources.push(pin.source);
          audition.pinTargets={sourceSha256:args.expectedSources?.[pin.source],frames:60,fps:30,
            skeleton:'somaskel77',keys:pin.keys};
        }
        if (args.intent) {
          audition.intent=args.intent;
          for (const item of candidates) item.intent=motionCue(args.intent,args.intent==='stop'?'conflict':'supported');
          if (args.intent==='stop') audition.recommendedIndex=null;
        }
        if (args.phases) {
          audition.phaseCount=args.phases.length;
          audition.phasesSha256=app.RuyiMotionPhases.digest(args.phases);
          for (const item of candidates) {
            item.frames=args.phases.at(-1).endFrame;
            item.phases=args.phases.map(({startFrame,endFrame,intent,criteria},i)=>({
              index:i+1,startFrame,endFrame,checks:criteria?{criteria:'passed'}:{},status:criteria?'passed':'measured',
              metrics:criteria?{frames:endFrame-startFrame}:{},issues:[],issueCount:0,
              ...(intent?{intent:motionCue(intent)}:{})}));
            if (args.phases.some(p=>p.intent)) item.phaseIntentStatus='supported';
            item.checks.phases=args.phases.some(p=>p.criteria)?'passed':'measured';
          }
        }
        return {ok:true,id,state:'done',files:[file],rlink:{schema,operation:name,profile:'motion',audition,
          sources,sourceHashes:args.expectedSources,
          artifacts:[{type:'motion.audition',role:'metadata',bytes:100,path:file,sha256:sha(file)}],
          checks:[{name:'artifact_integrity',status:'passed'},{name:'audition_constraints',status:'passed'}]}};
      }
      if (name==='kimodo_review') {
        const file='motions/'+id+'/review.mp4';
        const frames=Math.round(args.seconds*30),sourceStart=Math.round(args.start*30);
        return {ok:true,id,state:'done',files:[file],rlink:{schema,operation:name,profile:'motion',
          sources:[args.source],sourceHashes:args.expectedSources,checks:[{name:'artifact_integrity',status:'passed'}],
          artifacts:[{role:'preview',type:'video',bytes:1000,sha256:sha(file),path:file,frames,fps:30,sourceStart,
            sourceEnd:sourceStart+frames,sourceFps:30,frameAligned:true,sourceSha256:args.expectedSources[args.source]}]}};
      }
      const done=complete(id,sha(id+'bytes'));
      Object.assign(done.rlink.artifacts[0],{skeleton:'somaskel77',fidelity:'generated',candidate:1});
      if (args.segments?.length>1 && !args.promptBatch)
        done.rlink.artifacts[0].frames=args.segments.reduce((n,v)=>n+Math.floor(v.seconds*30+1e-8),0);
      if (args.promptBatch) {
        const count=args.segments.length;
        const frames=args.segments.map(s=>Math.floor(s.seconds*30+1e-8));
        done.rlink.promptBatch={count,frames,reuses:count-1,modelLoads:1,maxSeconds:900};
        done.rlink.artifacts=frames.map((n,i)=>({...done.rlink.artifacts[0],candidate:i+1,frames:n,
          path:'jobs/'+id+'/0'+(i+1)+'/motion.npz',sha256:sha(id+'motion'+i)}));
        done.files=done.rlink.artifacts.map(a=>a.path);
      }
      statusById.set(id,done);
      return {ok:true,id,state:'running',stage:'queued'};
    };
    return await work(scoped,sent,statusById);
  } finally { client.tools=tools;client.callTool=call; }
}

test('a plan that stopped at a report nobody here could read goes on once a later build reads it',()=>controlled(async(c,sent,cache)=>{
  const first=complete(sha('later-build').slice(0,32));
  Object.assign(first.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const [a]=(await status(first,c)).rlink.artifacts, body={activity:'general',seconds:2,refs:[a.ref],budget:{generations:0,candidates:0,reviews:1}};
  const engine=client.callTool;
  let known;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='motion_audition') return out;
    known=structuredClone(out);
    Object.assign(out.rlink.audition.candidates[0],{issues:[{metric:'wristOverbend',action:'review_wrist',value:3}],issueCount:1,eligible:false,status:'failed'});
    return out;
  };
  const plan=await getBrief(body,c);
  assert.equal(plan.next.tool,'motion_audition',JSON.stringify(plan));
  const {run}=(await runner(plan,c)).rlink, unread=(await link.inspect({action:'inspect',run},c,config)).receipt;
  assert.deepEqual([unread.state,unread.differs,unread.audition],['done',['report'],undefined]);
  const halted=await getBrief({id:plan.briefId},c);
  assert.deepEqual([halted.stage,halted.reasons,halted.next],['stop',['scope_changed'],undefined]);
  // The same job, asked for again after the workbench was updated. No new job, and the same digest.
  cache.set(known.id,known);
  const count=sent.filter(s=>s.name!=='kimodo_status').length, read=(await status(known,c)).rlink;
  assert.deepEqual([read.state,read.differs,read.digest,read.audition.recommendedIndex],['done',undefined,unread.digest,1]);
  const on=await getBrief({id:plan.briefId},c);
  assert.deepEqual([on.stage,on.next.tool],['review','kimodo_review'],JSON.stringify(on));
  assert.equal(sent.filter(s=>s.name!=='kimodo_status').length,count);
}));

test('a take whose own report has an unread part never reaches the end of a plan without a word about it',()=>controlled(async(c,sent,cache)=>{
  const engine=client.callTool;
  for (const [n,change] of [link=>{link.checks.push({name:'biomechanics_limits',status:'passed'});link.artifacts[0].biomechanics={schema:'ruyi.motion.biomechanics.v2'};},
    link=>{while (link.checks.length<26) link.checks.push({name:'later_check_'+link.checks.length,status:'passed'});}].entries()) {
    client.callTool=async(name,args)=>{
      const out=await engine(name,args);
      if (name==='kimodo_generate') change(cache.get(out.id).rlink);
      return out;
    };
    const plan=await getBrief({activity:'general',seconds:2+n/10,budget:{reviews:1}},c), end=await until(plan.briefId,c,undefined,plan);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview']],JSON.stringify(end));
    assert(end.guidance.some(t=>/^The selected take: .*its report has a part that this workbench cannot use/.test(t)),JSON.stringify(end.guidance));
  }
}));

test('a timing repair consumes exactly one edit and preserves original and rollback evidence',()=>controlled(async(c,sent)=>{
  const first=complete(sha('timing-brief').slice(0,32));
  Object.assign(first.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const a=(await status(first,c)).rlink.artifacts[0];
  const base={seconds:2,refs:[a.ref],timeMap:timeCurve(),groundMetres:0,budget:{reviews:0}};
  const original=client.callTool;
  const tools=client.tools.find(t=>t.name==='motion_compose').inputSchema.properties;
  // An engine that cannot do the edit gets no ticket, also when it changes after the plan.
  const refused=await getBrief(base,c);
  assert.deepEqual([refused.ok,refused.next],[false,undefined]);
  assert.match(refused.error,/lacks the requested edit/);
  tools.timeMap={};
  const plan=await getBrief(base,c);
  delete tools.timeMap;
  assert.equal(plan.stage,'repair',JSON.stringify(plan));
  assert.equal(plan.estimate.frameSteps,0);
  assert.deepEqual(plan.budget.limits,{generations:0,candidates:0,repairs:1,reviews:0,auditions:1,frameSteps:0});
  assert.equal((await runner(plan,c)).ok,false);
  tools.timeMap={};
  assert.equal((await runner(plan,c,{timeMap:{...timeCurve(),startFrame:1}})).ok,false);
  assert.equal(sent.length,1);
  let regression=false;
  client.callTool=async(name,args)=>{
    if (name!=='motion_compose') return original(name,args);
    const {expectedSources,clips,idempotencyKey,timeMap,groundMetres,expectedFrames,blender,unreal}=args;
    assert.deepEqual(clips,[{source:a.path}]);
    assert.deepEqual(expectedSources,{[a.path]:a.sha256});
    const id=sha(schema+'/motion/'+idempotencyKey).slice(0,32);
    const result=complete(id,sha(id));
    Object.assign(result.rlink.artifacts[0],{fidelity:'native_skeleton',skeleton:'somaskel77',
      sourceSha256:a.sha256,timeMap:timeReport(timeMap,regression)});
    Object.assign(result.rlink,{operation:name,sources:[a.path],sourceHashes:expectedSources,
      timeline:{ranges:[{source:a.path,sourceStart:0,sourceEnd:60,sourceFps:30,startFrame:0,endExclusive:60}]},
      settings:{timeMap,groundMetres,expectedFrames,blender,unreal}});
    result.rlink.checks.push({name:'outside_unchanged',status:'passed'},
      {name:'time_map_guard',status:regression?'failed':'passed'});
    return result;
  };
  const revised=await runner(plan,c);
  assert(revised.ok,JSON.stringify(revised));
  const next=await getBrief({id:plan.briefId},c);
  assert.equal(next.stage,'audition',JSON.stringify(next));
  assert.equal(next.timeMap.status,'applied');
  assert.notEqual(next.timeMap.ref,a.ref);
  assert.equal(next.timeMap.sourceRef,a.ref);
  assert.equal(next.timeMap.sourceSha256,a.sha256);
  await runner(next,c);
  const final=await getBrief(base,c);
  assert.equal(final.stage,'stop');
  assert.deepEqual(final.timeMap,next.timeMap);
  assert.equal(final.candidate,next.timeMap.ref);
  assert.deepEqual(final.budget.used,plan.budget.limits);
  assert.equal((await runner(plan,c)).ok,false);
  regression=true;
  const altered={...base,groundMetres:.01};
  assert((await runner(await getBrief(altered,c),c)).ok);
  const failed=await getBrief(altered,c);
  assert.equal(failed.timeMap.status,'reverted');
  assert.deepEqual(failed.reasons,['time_map_reverted']);
  assert.equal(failed.budget.used.auditions,0);
  assert(!failed.next && !failed.candidate);
  const initial=sent.length;
  const bill=await getBrief({costs:[plan.briefId,failed.briefId,plan.briefId]},c);
  assert.equal(bill.executed,false);
  assert.equal(sent.length,initial);
  assert.equal(bill.costs.briefs.length,2);
  assert.equal(bill.costs.jobs,3);
  assert.deepEqual(bill.costs.reserved,{...plan.budget.limits,repairs:2});
  assert.equal(bill.costs.timingEdits.rolledBack,1);
  assert.equal(bill.costs.engine.missingJobs,3);
  assert.equal(bill.costs.engine.summedMs,null);
  assert.equal(bill.costs.generation.reservedFrameStepsPerPass,null);
  assert.equal(bill.costs.providerTokens,null);
  assert(!JSON.stringify(bill).includes(a.path));
  assert.equal((await getBrief({...base,refs:[failed.timeMap.ref]},c)).stage,'blocked');
  const library=await link.inspect({action:'library'},c,config);
  const undo=library.items.find(m=>m.ref===failed.timeMap.ref);
  assert.equal(undo.timeMap.reason,'regression');
  assert.equal(undo.delivery,'time_map_reverted');
  assert.equal(undo.sourceSha256,a.sha256);
  assert.equal((await link.inspect({action:'compose',clips:[{ref:undo.ref}]},c,config)).ok,false);
  assert.equal((await link.inspect({action:'patch',ref:undo.ref,startFrame:10,endFrame:40,prompt:'Wave.'},c,config)).ok,false);
  const save={track:'rolled-back',expectedRevision:0,run:undo.run,ref:undo.ref,digest:undo.digest};
  assert.equal((await link.inspect(save,c,config,true)).code,'rlink.candidate');
  assert.equal((await link.inspect({...save,run:a.ref.split(':')[1],ref:a.ref,digest:library.items.find(m=>m.ref===a.ref).digest,
    layers:[{ref:a.ref,atMs:0},{ref:undo.ref,atMs:20}]},c,config,true)).code,'rlink.candidate');
  assert.equal((await getBrief({...base,budget:{repairs:0}},c)).stage,'stop');
  assert.equal((await getBrief({...base,seconds:3},c)).stage,'blocked');
  for (const change of [{refs:[]},{groundMetres:undefined},{timeMap:{...timeCurve(),endFrame:61}},
    {timeMap:{...timeCurve(),keys:[]}},{timeMap:null},{lockFeet:true},{suggestTimeMap:{}},
    {skeleton:'g1skel34'},{query:'unrelated'}])
    assert.equal((await getBrief({...base,...change},c)).ok,false,JSON.stringify(change));
}));

test('a body revision cannot expand its window, spend on the entire take or skip re-audition',()=>controlled(async(c,sent)=>{
  const first=complete(sha('body-brief').slice(0,32));
  Object.assign(first.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const a=(await status(first,c)).rlink.artifacts[0];
  const patch={startFrame:15,endFrame:45,bodyPart:'right-arm',strength:.8,blendFrames:8};
  const prompt='The actor waves with the right hand.';
  const spec={phases:[{activity:'walk',seconds:1},{activity:'turn',seconds:1}],refs:[a.ref],steps:24,
    returnNext:true,patch,budget:{generations:1,candidates:1,reviews:0,frameSteps:720}};
  const preflight=(change={},text=prompt)=>getBrief({...spec,...change},c,text);
  const generator=client.tools.find(t=>t.name==='kimodo_generate').inputSchema.properties;
  assert.match((await preflight()).error,/lacks the requested edit/);
  generator.replaceRange={};
  const plan=await preflight();
  delete generator.replaceRange;
  assert.equal(plan.stage,'generate',JSON.stringify(plan));
  assert.equal(plan.estimate.frames,60);
  assert.equal(plan.estimate.generatedFrames,30);
  assert.equal(plan.estimate.frameSteps,720);
  assert.equal(plan.budget.limits.repairs,0);
  const {replaceRange,segments}=plan.next.arguments;
  assert.deepEqual(replaceRange,{...patch,source:a.path});
  assert.deepEqual(segments,[{text:prompt,seconds:1}]);
  assert.equal((await runner(plan,c)).ok,false);
  generator.replaceRange={};
  for (const change of [{replaceRange:{...replaceRange,bodyPart:'fullbody'}},{segments:[{text:prompt,seconds:2}]},
    {segments:[{text:'Other prompt',seconds:1}]},{quality:{attempts:2}},{device:'cuda'}])
    assert.equal((await runner(plan,c,change)).ok,false);
  assert.equal(sent.length,1);
  for (const change of [{frameSteps:719},{generations:0},{candidates:0},{auditions:0}]) {
    const limited=await preflight({budget:{...spec.budget,...change}});
    assert.equal(limited.stage,'stop');
    assert(!limited.next);
  }
  for (const change of [{endFrame:44},{startFrame:-1},{bodyPart:'nose'},{strength:0},{blendFrames:16},{source:a.path}])
    assert.equal((await preflight({patch:{...patch,...change}})).ok,false);
  for (const change of [{refs:[]},{samples:2},{skeleton:'somaskel30'},{timeMap:timeCurve()},{lockFeet:true}])
    assert.equal((await preflight(change)).ok,false);
  assert.equal((await preflight({},'')).ok,false);
  assert.equal((await preflight({},'private\ntext')).ok,false);
  const original=client.callTool;
  client.callTool=async(name,args)=>{
    if (name!=='kimodo_generate') return original(name,args);
    assert.deepEqual(args.replaceRange,replaceRange);
    assert.deepEqual(args.expectedSources,{[a.path]:a.sha256});
    assert.equal(args.quality.attempts,1);
    assert.equal(args.review,false);
    const id=sha(schema+'/motion/'+args.idempotencyKey).slice(0,32);
    const result=complete(id,sha(id));
    Object.assign(result.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77',seed:args.seed});
    Object.assign(result.rlink,{sources:[a.path],sourceHashes:args.expectedSources,
      replaceRange:{...args.replaceRange,generatedFrames:30,preservedFrames:30}});
    result.rlink.checks.push({name:'outside_unchanged',status:'passed'},{name:'unselected_unchanged',status:'passed'});
    return result;
  };
  const audit=await runner(plan,c);
  assert.equal(audit.stage,'audition',JSON.stringify(audit));
  assert.equal(audit.patch.sourceRef,a.ref);
  assert.equal(audit.patch.generatedFrames,30);
  assert.equal(audit.patch.preservedFrames,30);
  assert.equal(audit.budget.used.frameSteps,720);
  const final=await runner(audit,c);
  assert.equal(final.stage,'stop',JSON.stringify(final));
  assert.equal(final.candidate,audit.patch.ref);
  assert.deepEqual(final.patch,audit.patch);
  // The audition never looked at the pose the patch was made for.
  assert(final.guidance.some(t=>/^Not checked: whether the patch reached the requested pose/.test(t)),JSON.stringify(final.guidance));
  const summary=await getBrief({costs:[plan.briefId]},c);
  assert.equal(summary.costs.jobs,2);
  assert.deepEqual(summary.costs.reserved,plan.budget.limits);
  assert.equal(summary.costs.generation.distinctOutputs,1);
  assert.equal(summary.costs.generation.passedAtLeastOnce,1);
  assert.equal(summary.costs.generation.reservedFrameStepsPerPass,720);
  assert.equal(summary.costs.providerTokens,null);
  assert(!JSON.stringify(summary).includes(prompt));
  const listing=(await link.inspect({action:'library'},c,config)).items.find(m=>m.ref===audit.patch.ref);
  assert.deepEqual(listing.patch,{...patch,sourceSha256:a.sha256,generatedFrames:30,preservedFrames:30});
  assert.deepEqual(final.budget.used,plan.budget.limits);
  const job=sent.find(s=>s.name==='motion_audition');
  assert.equal(job.args.phases.at(-1).endFrame,60);
  assert.notEqual(job.args.motions[0],a.path);
  const journal=path.join(storeOf(c.workingDir),'brief-'+plan.briefId+'-01.json');
  assert(!fs.readFileSync(journal,'utf8').includes(prompt));
  assert.equal((await runner(plan,c)).ok,false);
  const ids=[plan.briefId];
  for (const input of [{costs:[]},{costs:[...ids,sha('unknown')]},{costs:Array(13).fill(plan.briefId)},
    {costs:ids,id:plan.briefId},{costs:ids,returnNext:true},{costs:[1]}]) assert.equal((await getBrief(input,c)).ok,false);
  assert.equal((await getBrief({costs:ids},c,prompt)).ok,false);
  assert.equal((await getBrief({costs:ids},{...c,session:{...c.session,id:'another'}})).ok,false);
  fs.appendFileSync(journal,'!');
  assert.equal((await getBrief({costs:ids},c)).ok,false);
}));

function footSample(g=0,y=-.01,index=42) {
  return {status:'measured',points:6,groundMetres:g,side:'right',joint:'right-toe-end',minimumMetres:y,
    maxPenetrationMetres:g===null?null:Math.max(0,g-y),firstPeakFrame:index};
}

test('six-point clearance requires real toe ends and an exact ground, side and absolute frame',()=>{
  const {RuyiMotionAssessment:a,RuyiMotionPhases:phase,RuyiMotionEvidence:ev}=app;
  const source='jobs/'+sha('six').slice(0,32)+'/01/motion.npz',digest=sha('sole');
  const metric='maxSixPointPenetrationMetres';
  const plan=[{startFrame:0,endFrame:30,criteria:{framesMin:30}},
    {startFrame:30,endFrame:60,criteria:{[metric]:.012}}];
  const read=(edit=()=>{})=>{
    const phases=plan.map(({startFrame,endFrame},i)=>({index:i+1,startFrame,endFrame,status:'passed',
      checks:{criteria:'passed'},metrics:i?{footClearance:footSample(),[metric]:.01}:{frames:30},issues:[],issueCount:0}));
    const row={index:1,sha256:digest,frames:60,fps:30,joints:77,status:'passed',eligible:true,
      checks:{phases:'passed',criteria:'passed'},score:99,issueCount:0,issues:[],metrics:structuredClone(phases[1].metrics),phases};
    const audition={schema:'ruyi.motion.audition.v1',status:'passed',count:1,phaseCount:2,phasesSha256:phase.digest(plan),
      eligibleCount:1,recommendedIndex:1,reviewRequired:true,candidates:[row]};
    edit(row,phases[1].metrics,audition);
    return a.audition({sources:[source],sourceHashes:{[source]:digest},audition},{},ev.sameSettings);
  };
  const actual=read();
  assert(phase.matches(actual,plan,0));
  assert(!phase.matches(actual,plan,1));
  assert(!phase.matches(actual,plan));
  assert.deepEqual(phase.report(actual.candidates[0])[1].footClearance,footSample());
  assert.deepEqual(a.footClearance(footSample(null),30,60,77),footSample(null));
  for (const part of [{firstPeakFrame:29},{firstPeakFrame:60},{side:'left'},{points:4},{joint:'right-hip'},
    {minimumMetres:.01},{groundMetres:.003},{maxPenetrationMetres:0},{note:'extra'}])
    assert(!read((r,m)=>Object.assign(m.footClearance,part)),JSON.stringify(part));
  for (const edit of [r=>r.joints=22,(r,m)=>delete m[metric],(r,m)=>delete m.footClearance,
    r=>delete r.metrics.footClearance,r=>r.metrics[metric]=0,(r,m)=>m.footClearance=footSample(null)])
    assert(!read(edit));
  const failure=change=>read((r,m,audit)=>{
    const issue={metric,action:'review_foot_clearance',joint:'right-toe-end',value:.01,limit:0,frames:[42,43]};
    change?.(issue);
    Object.assign(r,{eligible:false,status:'failed',issueCount:1,issues:[issue]});
    r.checks.criteria='failed';
    Object.assign(audit,{eligibleCount:0,status:'failed',recommendedIndex:null});
  });
  assert(failure());
  for (const invalid of [{joint:'left-toe-end'},{frames:[41,42]},{frames:[42,44]},{action:'review_ground'},
    {value:0},{limit:.01},{limit:-1},{frames:null}]) assert(!failure(issue=>Object.assign(issue,invalid)));
  assert.equal(ev.timing({schema:'ruyi.motion.timing.v1',lane:'cpu',priority:'background',totalMs:25}).priority,'background');
  assert.equal(ev.timing({schema:'ruyi.motion.timing.v1',lane:'cpu',priority:'other',totalMs:25}).priority,undefined);
});

test('no six-point work is admitted without a plane, compatible rig and capable engine',()=>controlled(async(c,sent)=>{
  const metric='maxSixPointPenetrationMetres',criteria={[metric]:.02};
  const action={activity:'walk',seconds:2,groundMetres:0,criteria};
  const phases=[{activity:'walk',seconds:1,criteria},{activity:'idle',seconds:1}];
  const actions=[action,{activity:'turn',seconds:2}];
  for (const input of [{criteria},{phases},{actions:[{activity:'walk',seconds:2,criteria},actions[1]]},
    {...action,skeleton:'smplx22'},{phases,skeleton:'g1skel34',groundMetres:0}]) {
    const result=await getBrief(input,c);
    assert.equal(result.stage,'blocked',JSON.stringify(result));
    assert.equal(result.next,undefined);
  }
  for (const value of [-1,10.01,null,'0'])
    assert.equal((await getBrief({...action,criteria:{[metric]:value}},c)).ok,false);
  const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  for (const request of [action,{phases,groundMetres:0},{actions}]) {
    const refused=await getBrief(request,c);
    assert.deepEqual([refused.ok,refused.next],[false,undefined]);
    assert.match(refused.error,/cannot verify the requested .*foot clearance/);
    // The submission asks again, because the engine may change after the plan.
    fields.criteria.properties[metric]={type:'number'};
    const first=await getBrief(request,c);
    delete fields.criteria.properties[metric];
    assert.equal(first.stage,'generate',JSON.stringify(first));
    assert.equal((await runner(first,c)).ok,false);
  }
  assert.equal(sent.length,0);
  fields.criteria.properties[metric]={type:'number'};
  const first=await getBrief({...action,budget:{reviews:0}},c);
  assert((await runner(first,c)).ok);
  const next=await getBrief({id:first.briefId},c);
  assert.equal(next.stage,'audition');
  assert((await runner(next,c)).ok);
  assert.equal(sent.find(t=>t.name==='motion_audition').args.criteria[metric],.02);
  const result=await getBrief({id:first.briefId},c);
  assert.equal(result.stage,'stop');
  assert.deepEqual(result.reasons,['scope_changed']);
}));

test('six-point authorization uses the declared ground even if the candidate is marked passed',()=>controlled(async(c)=>{
  const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  const metric='maxSixPointPenetrationMetres';
  fields.criteria.properties[metric]={type:'number'};
  const original=client.callTool;
  client.callTool=async(name,args)=>{
    const result=await original(name,args);
    if (name==='motion_audition') {
      const f=footSample();
      Object.assign(result.rlink.audition.candidates[0].metrics,{[metric]:f.maxPenetrationMetres,footClearance:f});
    }
    return result;
  };
  for (const [groundMetres,limit,ok] of [[.01,.01,false],[0,.009,false],[0,.01,true]]) {
    const draft=await getBrief({seconds:2,groundMetres,criteria:{[metric]:limit},budget:{reviews:0}},c);
    assert((await runner(draft,c)).ok);
    const audit=await getBrief({id:draft.briefId},c);
    assert((await runner(audit,c)).ok);
    const result=await getBrief({id:draft.briefId},c);
    if (!ok) assert.deepEqual(result.reasons,['scope_changed']);
    else {
      assert(result.candidate,JSON.stringify(result));
      assert.deepEqual(result.audition.shortlist[0].footClearance,footSample());
    }
  }
}));

test('pinTargets binds bounded whole-body and effector pins to a relative somaskel master',()=>{
  const {RuyiMotionPolicy:p,RuyiMotionSequence:seq}=app;
  const full={type:'fullbody',sourceFrame:12,targetFrame:30,maxDistanceMetres:.05,maxRotationDegrees:15,
    join:{order:'source_then_target',maxVelocityGapMetresPerSecond:2,maxAngularGapDegreesPerSecond:90}};
  const hand={type:'left-hand',sourceFrame:8,targetFrame:40,maxDistanceMetres:.03,
    join:{order:'target_then_source',maxVelocityGapMetresPerSecond:1}};
  const foot={type:'right-foot',sourceFrame:9,targetFrame:40,maxDistanceMetres:.02};
  const source='jobs/'+sha('pin-policy').slice(0,32)+'/motion.npz';
  const valid={source,keys:[full,hand,foot]};
  assert.equal(p.pinTargets(valid),true);
  assert.equal(p.criteria({pinTargets:valid}),true);
  for (const name of ['jobs/AB.npz','jobs/a.NPZ','jobs/a.Npz'])
    assert.equal(p.criteria({pinTargets:{...valid,source:name}}),true,name);
  assert.equal(p.pinTargets({...valid,source:'jobs/a.zip'}),false);
  for (const change of [{source:'a\\b.npz'},{source:'C:/a.npz'},{source:'../a.npz'},{source:'a//b.npz'},
    {source:'a/./b.npz'},{source:'a\u0000b.npz'},{source:'a/b.txt'},{sourceFps:24},{sourceFps:30},{sourceFps:null},
    {extra:true},{keys:[]},{keys:Array.from({length:17},(_,i)=>({type:'left-hand',sourceFrame:i,targetFrame:i,maxDistanceMetres:.1}))}]) {
    assert.equal(p.pinTargets({...valid,...change}),false,JSON.stringify(change));
    assert.equal(p.criteria({pinTargets:{...valid,...change}}),false,JSON.stringify(change));
  }
  for (const bad of [
    [{...full,maxRotationDegrees:undefined}],
    [{...hand,maxRotationDegrees:5}],
    [{...hand,join:{...hand.join,maxAngularGapDegreesPerSecond:10}}],
    [{...full,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:2}}],
    [{...full,join:{...full.join,order:'sideways'}}],
    [hand,{...hand,sourceFrame:9}],
    [{...full,targetFrame:40},hand],
    [full,full],
    [{...full,extra:1}],
    [{...hand,join:{...hand.join,note:'x'}}],
    [{...full,sourceFrame:3600}],
    [{...full,targetFrame:-1}],
    [{...full,maxDistanceMetres:10.01}],
    [{...full,maxRotationDegrees:181}],
    [{...full,join:{...full.join,maxVelocityGapMetresPerSecond:1001}}],
    [{...full,join:{...full.join,maxAngularGapDegreesPerSecond:21601}}]
  ]) {
    assert.equal(p.pinTargets({source,keys:bad}),false,JSON.stringify(bad));
    assert.equal(p.criteria({pinTargets:{source,keys:bad}}),false,JSON.stringify(bad));
  }
  const phases=[{activity:'walk',seconds:1,criteria:{pinTargets:valid}},{activity:'idle',seconds:1}];
  assert.equal(seq.compile({phases},undefined,sha),undefined);
  assert.equal(seq.compile({phases:[{activity:'walk',seconds:1},{activity:'idle',seconds:1}]},undefined,sha).sequence.phases.length,2);
});

test('pose pin receipts recompute every row from its bounds and verify issues, sources and gates',()=>{
  const {RuyiMotionAssessment:a}=app;
  const one='jobs/'+sha('pin-one').slice(0,32)+'/motion.npz';
  const two='jobs/'+sha('pin-two').slice(0,32)+'/motion.npz';
  const pin='jobs/'+sha('pin-source').slice(0,32)+'/motion.npz';
  const sources=[one,two,pin],sourceHashes=Object.fromEntries(sources.map(s=>[s,sha(s)]));
  const keys=[
    {type:'fullbody',sourceFrame:10,targetFrame:20,maxDistanceMetres:.05,maxRotationDegrees:10,
      join:{order:'source_then_target',maxVelocityGapMetresPerSecond:2,maxAngularGapDegreesPerSecond:60}},
    {type:'left-hand',sourceFrame:5,targetFrame:30,maxDistanceMetres:.03,
      join:{order:'target_then_source',maxVelocityGapMetresPerSecond:1}},
    {type:'right-foot',sourceFrame:5,targetFrame:25,maxDistanceMetres:.04}
  ];
  const passed=[{status:'passed',distanceMetres:.01,rotationDegrees:2,velocityGapMetresPerSecond:.5,
      angularGapDegreesPerSecond:5,reason:null},
    {status:'passed',distanceMetres:.01,rotationDegrees:null,velocityGapMetresPerSecond:.2,
      angularGapDegreesPerSecond:null,reason:null},
    {status:'passed',distanceMetres:.01,rotationDegrees:null,velocityGapMetresPerSecond:null,
      angularGapDegreesPerSecond:null,reason:null}];
  const failed=[{status:'failed',distanceMetres:.06,rotationDegrees:2,velocityGapMetresPerSecond:.5,
      angularGapDegreesPerSecond:5,reason:null},
    {status:'inconclusive',distanceMetres:null,rotationDegrees:null,velocityGapMetresPerSecond:null,
      angularGapDegreesPerSecond:null,reason:'outside_clip'},
    {status:'passed',distanceMetres:.01,rotationDegrees:null,velocityGapMetresPerSecond:null,
      angularGapDegreesPerSecond:null,reason:null}];
  const issues=[
    {metric:'pinTargets',pin:0,quantity:'distanceMetres',action:'review_pose_pin',
      value:.06,limit:.05,frames:[20,22]},
    {metric:'pinTargets',pin:1,action:'missing_evidence',value:null,limit:null,frames:null}
  ];
  const base={
    schema:'ruyi.motion.audition.v1',status:'passed',count:2,eligibleCount:1,recommendedIndex:1,reviewRequired:true,
    pinTargets:{sourceSha256:sourceHashes[pin],frames:60,fps:30,skeleton:'somaskel77',keys},
    candidates:[
      {index:1,sha256:sourceHashes[one],frames:60,fps:30,joints:77,status:'passed',eligible:true,
        checks:{criteria:'passed'},score:95,issueCount:0,issues:[],metrics:{pinTargets:structuredClone(passed)}},
      {index:2,sha256:sourceHashes[two],frames:30,fps:30,joints:77,status:'failed',eligible:false,
        checks:{criteria:'failed'},score:80,issueCount:2,issues:structuredClone(issues),metrics:{pinTargets:structuredClone(failed)}}
    ]
  };
  const read=(edit=()=>{},list=sources)=>{
    const v=structuredClone(base);
    edit(v,v.candidates[0],v.candidates[1],v.pinTargets);
    return a.audition({sources:list,sourceHashes,audition:v},{},require('node:util').isDeepStrictEqual);
  };
  const good=read();
  assert(good);
  assert.equal(good.pinTargets.sourceSha256,sourceHashes[pin]);
  assert.deepEqual(good.pinTargets.keys,keys);
  assert.equal(good.candidates[1].metrics.pinTargets[0].status,'failed');
  assert.equal(good.candidates[1].issues[0].quantity,'distanceMetres');
  assert.equal(good.candidates[1].issues[0].pin,0);
  assert(good.candidates[1].issues[1].pin===1 && good.candidates[1].issues[1].action==='missing_evidence');
  const withRequest=request=>a.audition({sources,sourceHashes,request,audition:structuredClone(base)}, {},
    require('node:util').isDeepStrictEqual);
  assert(withRequest({criteria:{pinTargets:{source:pin,keys}}}));
  assert(withRequest({sourceFps:30,criteria:{pinTargets:{source:pin,keys}}}));
  assert.equal(withRequest({sourceFps:24,criteria:{pinTargets:{source:pin,keys}}}),undefined);
  assert.equal(withRequest({sourceFps:null,criteria:{pinTargets:{source:pin,keys}}}),undefined);
  assert.equal(withRequest({criteria:{pinTargets:{source:pin,keys:[keys[0]]}}}),undefined);
  assert.equal(withRequest({criteria:{pinTargets:{source:one,keys}}}),undefined);
  for (const edit of [
    (_,c)=>c.metrics.pinTargets[0].distanceMetres=.08,
    (_,__,c)=>c.metrics.pinTargets[0].distanceMetres=.04,
    (_,c)=>c.metrics.pinTargets[0].status='failed',
    (_,__,c)=>c.metrics.pinTargets[0].status='passed',
    (_,__,c)=>c.metrics.pinTargets[1].status='passed',
    (_,__,c)=>c.metrics.pinTargets[1].distanceMetres=0,
    (_,__,c)=>c.metrics.pinTargets[1].reason='unknown',
    (_,__,c)=>c.metrics.pinTargets[0].extra=1,
    (_,__,c)=>c.metrics.pinTargets.pop(),
    (v,c)=>c.metrics.pinTargets[0].rotationDegrees=null,
    (v,c)=>c.metrics.pinTargets[1].rotationDegrees=0,
    (v,c)=>c.metrics.pinTargets[2].velocityGapMetresPerSecond=0,
    v=>v.candidates[1].issues[0].quantity='rotationDegrees',
    v=>v.candidates[1].issues[0].value=.07,
    v=>v.candidates[1].issues[0].limit=.06,
    v=>v.candidates[1].issues[0].frames=[20,23],
    v=>v.candidates[1].issues[0].action='review_ground',
    v=>v.candidates[1].issues[0].pin=1,
    v=>v.candidates[1].issues[1].frames=[29,31],
    v=>v.candidates[1].issues[1].value=0,
    v=>v.candidates[1].issues[1].limit=0,
    v=>v.pinTargets.sourceSha256=sha('other'),
    v=>v.pinTargets.frames=0,
    v=>v.pinTargets.fps=24,
    v=>v.pinTargets.skeleton='smplx22',
    (v,c1,c2)=>c2.checks.criteria='passed',
    (v,c1,c2)=>{c2.status='passed';c2.eligible=true;c2.checks.criteria='passed';c2.issueCount=0;c2.issues=[];
      v.eligibleCount=2;}
  ]) assert.equal(read(edit),undefined,edit.toString());
  // Pin issues are a duplicate-free subset of the gates, never fewer than expected
  // overall, and complete when nothing was truncated.
  const extra={metric:'leftKneeFlexion',action:'missing_evidence',value:null,limit:180,frames:null};
  assert.equal(read(v=>{v.candidates[1].issueCount=1;v.candidates[1].issues=[structuredClone(issues[0])];}),undefined);
  assert.equal(read(v=>{v.candidates[1].issueCount=4;v.candidates[1].issues=structuredClone([issues[0],issues[0],issues[1]]);}),undefined);
  assert.equal(read(v=>{v.candidates[1].issueCount=2;v.candidates[1].issues=structuredClone([issues[0],extra]);}),undefined);
  assert(read(v=>{v.candidates[1].issueCount=5;v.candidates[1].issues=structuredClone([issues[0],issues[1],extra]);}));
  assert(read(v=>{v.candidates[1].issueCount=5;v.candidates[1].issues=structuredClone([issues[0],extra,extra]);}));
  // The engine de-duplicates pin sources by path, not by content.
  const copy='jobs/'+sha('pin-copy').slice(0,32)+'/motion.npz';
  sourceHashes[copy]=sourceHashes[one];
  assert(read(v=>{v.pinTargets.sourceSha256=sourceHashes[one];},[one,two,copy]));
  assert(read(v=>{v.pinTargets.sourceSha256=sourceHashes[one];},[one,two]));
  assert.equal(read(()=>{},[one,two]),undefined);
  const other='jobs/'+sha('pin-extra').slice(0,32)+'/motion.npz';
  sourceHashes[other]=sha(other);
  assert.equal(read(()=>{},[one,two,other]),undefined);
  assert.equal(read(()=>{},[one,two,pin,other]),undefined);
  const inconclusiveGate=criteria=>read((v,c1,c2)=>{
    c2.metrics.pinTargets[0]=structuredClone(passed[0]);
    c2.status='inconclusive';
    c2.eligible=false;
    c2.issueCount=1;
    c2.issues=[structuredClone(issues[1])];
    c2.checks.criteria=criteria;
  });
  assert(inconclusiveGate('inconclusive'));
  assert.equal(inconclusiveGate('passed'),undefined);
});

test('pin rows use the first exceeded bound in order and keep missing evidence strict',()=>{
  const {RuyiMotionAssessment:a}=app;
  const source='jobs/'+sha('pin-order').slice(0,32)+'/motion.npz';
  const keys=[{type:'fullbody',sourceFrame:0,targetFrame:20,maxDistanceMetres:.05,maxRotationDegrees:10,
    join:{order:'target_then_source',maxVelocityGapMetresPerSecond:2,maxAngularGapDegreesPerSecond:60}},
    {type:'left-hand',sourceFrame:0,targetFrame:10,maxDistanceMetres:.05}];
  const base=(row,issue,spec=keys,frames=60)=>{
    const rows=spec.length===2?[row,{status:'passed',distanceMetres:.01,rotationDegrees:null,
      velocityGapMetresPerSecond:null,angularGapDegreesPerSecond:null,reason:null}]:[row];
    const v={schema:'ruyi.motion.audition.v1',status:'failed',count:1,eligibleCount:0,recommendedIndex:null,
      reviewRequired:true,pinTargets:{sourceSha256:sha(source),frames:60,fps:30,skeleton:'somaskel77',keys:spec},
      candidates:[{index:1,sha256:sha(source),frames,fps:30,joints:77,status:'failed',eligible:false,
        checks:{criteria:'failed'},score:50,issueCount:1,issues:[issue],
        metrics:{pinTargets:rows}}]};
    return a.audition({sources:[source],sourceHashes:{[source]:sha(source)},audition:v},{},
      require('node:util').isDeepStrictEqual);
  };
  const rotation={status:'failed',distanceMetres:.04,rotationDegrees:12,velocityGapMetresPerSecond:.5,
    angularGapDegreesPerSecond:5,reason:null};
  const rotationIssue={metric:'pinTargets',pin:0,quantity:'rotationDegrees',action:'review_pose_pin',
    value:12,limit:10,frames:[19,21]};
  assert(base(rotation,rotationIssue));
  assert.equal(base(rotation,{...rotationIssue,quantity:'distanceMetres',value:.04,limit:.05}),undefined);
  const both={...rotation,distanceMetres:.06};
  assert(base(both,{metric:'pinTargets',pin:0,quantity:'distanceMetres',action:'review_pose_pin',
    value:.06,limit:.05,frames:[19,21]}));
  assert.equal(base(both,{...rotationIssue,value:.06,limit:.05}),undefined);
  const missing={status:'inconclusive',distanceMetres:null,rotationDegrees:null,velocityGapMetresPerSecond:null,
    angularGapDegreesPerSecond:null,reason:'missing_evidence'};
  const missingIssue={metric:'pinTargets',pin:0,action:'missing_evidence',value:null,limit:null,frames:null};
  const inconclusive=base(missing,missingIssue);
  assert.equal(inconclusive.candidates[0].metrics.pinTargets[0].reason,'missing_evidence');
  assert.equal(base(missing,{...missingIssue,quantity:'distanceMetres'}),undefined);
  assert.equal(base(missing,{...missingIssue,pin:2}),undefined);
  assert.equal(base(missing,{...missingIssue,frames:[19,21]}),undefined);
  assert.equal(base(missing,{...missingIssue,frames:[20,22]}),undefined);
  // Failed pin frames stay inside the candidate; target_then_source at frame zero is rejected.
  assert.equal(base(rotation,{...rotationIssue,frames:[-1,1]},[{...keys[0],targetFrame:0}]),undefined);
  const hand={status:'failed',distanceMetres:.06,rotationDegrees:null,velocityGapMetresPerSecond:null,
    angularGapDegreesPerSecond:null,reason:null};
  const handIssue={metric:'pinTargets',pin:0,quantity:'distanceMetres',action:'review_pose_pin',
    value:.06,limit:.05,frames:[59,60]};
  assert(base(hand,handIssue,[{...keys[1],targetFrame:59}]));
  assert.equal(base(hand,{...handIssue,frames:[60,61]},[{...keys[1],targetFrame:60}]),undefined);
});

test('pose pin rows enforce in-range anchors, inconclusive reasons and finite numbers',()=>{
  const {RuyiMotionAssessment:a}=app;
  const source='jobs/'+sha('pin-frames').slice(0,32)+'/motion.npz', digest=sha(source);
  const sourceHashes={[source]:digest};
  const baseRow=(patch={})=>({status:'passed',distanceMetres:.01,rotationDegrees:null,
    velocityGapMetresPerSecond:null,angularGapDegreesPerSecond:null,reason:null,...patch});
  const inc=(reason,patch={})=>baseRow({status:'inconclusive',distanceMetres:null,rotationDegrees:null,
    velocityGapMetresPerSecond:null,angularGapDegreesPerSecond:null,reason,...patch});
  const issue=(quantity,value,limit,frames)=>
    ({metric:'pinTargets',pin:0,quantity,action:'review_pose_pin',value,limit,frames});
  const read=(row,spec={},options={})=>{
    const {frames=60,summaryFrames=60,gate}=options;
    const k={type:'left-hand',sourceFrame:0,targetFrame:20,maxDistanceMetres:.05,...spec};
    let rowIssue=gate;
    if (rowIssue===undefined && row.status==='inconclusive')
      rowIssue={metric:'pinTargets',pin:0,action:'missing_evidence',value:null,limit:null,frames:null};
    const candidate={index:1,sha256:digest,frames,fps:30,joints:77,status:row.status,
      eligible:row.status==='passed',checks:{criteria:row.status},score:50,
      issueCount:rowIssue?1:0,issues:rowIssue?[rowIssue]:[],metrics:{pinTargets:[row]}};
    const v={schema:'ruyi.motion.audition.v1',status:row.status,count:1,
      eligibleCount:row.status==='passed'?1:0,recommendedIndex:row.status==='passed'?1:null,reviewRequired:true,
      pinTargets:{sourceSha256:digest,frames:summaryFrames,fps:30,skeleton:'somaskel77',keys:[k]},
      candidates:[candidate]};
    return a.audition({sources:[source],sourceHashes,audition:v},{},require('node:util').isDeepStrictEqual);
  };
  assert(read(baseRow()));
  // Measured numbers are finite, non-negative, reject -0 and cap only rotation at 180.
  assert.equal(read(baseRow({distanceMetres:-1})),undefined);
  assert.equal(read(baseRow({distanceMetres:-0})),undefined);
  assert.equal(read(baseRow({distanceMetres:Infinity})),undefined);
  assert.equal(read(baseRow({distanceMetres:NaN})),undefined);
  const full={type:'fullbody',sourceFrame:0,targetFrame:20,maxDistanceMetres:.05,maxRotationDegrees:180};
  assert(read(baseRow({rotationDegrees:180}),full));
  assert.equal(read(baseRow({rotationDegrees:180.0001}),full),undefined);
  assert.equal(read(baseRow({rotationDegrees:-0}),full),undefined);
  assert.equal(read(baseRow({rotationDegrees:-1}),full),undefined);
  const join={sourceFrame:1,targetFrame:20,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}};
  assert(read(baseRow({velocityGapMetresPerSecond:.5}),join));
  assert.equal(read(baseRow({velocityGapMetresPerSecond:-0}),join),undefined);
  assert.equal(read(baseRow({velocityGapMetresPerSecond:-1}),join),undefined);
  assert(read(baseRow({status:'failed',distanceMetres:2e6}),
    {}, {gate:issue('distanceMetres',2e6,.05,[20,21])}));
  assert(read(baseRow({status:'failed',velocityGapMetresPerSecond:2e6}),join,
    {gate:issue('velocityGapMetresPerSecond',2e6,1,[20,22])}));
  const fullJoin={type:'fullbody',sourceFrame:0,targetFrame:20,maxDistanceMetres:.05,maxRotationDegrees:180,
    join:{order:'target_then_source',maxVelocityGapMetresPerSecond:2,maxAngularGapDegreesPerSecond:60}};
  assert(read(baseRow({status:'failed',distanceMetres:.04,rotationDegrees:1,
    velocityGapMetresPerSecond:.5,angularGapDegreesPerSecond:2e6}),fullJoin,
    {gate:issue('angularGapDegreesPerSecond',2e6,60,[19,21])}));
  assert.equal(read(baseRow({rotationDegrees:1,velocityGapMetresPerSecond:.5,
    angularGapDegreesPerSecond:-0}),fullJoin),undefined);
  assert.equal(read(baseRow({rotationDegrees:1,velocityGapMetresPerSecond:.5,
    angularGapDegreesPerSecond:Infinity}),fullJoin),undefined);
  // Passed and failed rows stay inside the candidate, including the join neighbour.
  assert.equal(read(baseRow(),{targetFrame:60},{frames:60}),undefined);
  assert.equal(read(baseRow({status:'failed',distanceMetres:.06}),{targetFrame:60},
    {frames:60,gate:issue('distanceMetres',.06,.05,[60,61])}),undefined);
  const st={sourceFrame:1,targetFrame:59,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}};
  assert.equal(read(baseRow({velocityGapMetresPerSecond:0}),st),undefined);
  assert(read(baseRow({velocityGapMetresPerSecond:0}),{...st,targetFrame:58}));
  const ts={targetFrame:0,join:{order:'target_then_source',maxVelocityGapMetresPerSecond:1}};
  assert.equal(read(baseRow({velocityGapMetresPerSecond:0}),ts),undefined);
  assert(read(baseRow({velocityGapMetresPerSecond:0}),{...ts,targetFrame:1}));
  // Inconclusive reasons agree with the candidate length and join neighbour.
  assert(read(inc('outside_clip'),{targetFrame:60}));
  assert.equal(read(inc('outside_clip')),undefined);
  assert(read(inc('missing_neighbour'),ts));
  assert.equal(read(inc('missing_neighbour'),{...ts,targetFrame:1}),undefined);
  assert.equal(read(inc('missing_neighbour')),undefined);
  assert.equal(read(inc('missing_neighbour'),{targetFrame:60}),undefined);
  assert(read(inc('missing_neighbour'),
    {sourceFrame:1,targetFrame:59,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}}));
  assert.equal(read(inc('missing_neighbour',{distanceMetres:0}),ts),undefined);
  assert(read(inc('missing_evidence')));
  assert(read(inc('estimated_source'),{targetFrame:60}));
  // The summary must keep source anchors and the source-side join neighbour in range.
  assert.equal(read(baseRow(),{sourceFrame:60}),undefined);
  assert(read(baseRow(),{sourceFrame:59}));
  assert.equal(read(baseRow({velocityGapMetresPerSecond:0}),
    {sourceFrame:0,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}}),undefined);
  assert(read(baseRow({velocityGapMetresPerSecond:0}),
    {sourceFrame:1,join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}}));
  assert.equal(read(baseRow({velocityGapMetresPerSecond:0}),
    {sourceFrame:59,join:{order:'target_then_source',maxVelocityGapMetresPerSecond:1}}),undefined);
  assert(read(baseRow({velocityGapMetresPerSecond:0}),
    {sourceFrame:58,join:{order:'target_then_source',maxVelocityGapMetresPerSecond:1}}));
});

test('a pin source and a style reference coexist and the reference stays last',()=>{
  const {RuyiMotionAssessment:a}=app;
  const pin='jobs/'+sha('pin-ref-pin').slice(0,32)+'/motion.npz';
  const ref='jobs/'+sha('pin-ref-style').slice(0,32)+'/motion.npz';
  const clip='jobs/'+sha('pin-ref-clip').slice(0,32)+'/motion.npz';
  const sourceHashes={[pin]:sha(pin),[ref]:sha(ref),[clip]:sha(clip)};
  const metric=['leftElbowFlexion','rightElbowFlexion','leftKneeFlexion','rightKneeFlexion',
    'trunkLean','pelvisTilt','shoulderTilt','shoulderPelvisYaw'];
  const reference={schema:'ruyi.motion.reference.v1',status:'ready',advisoryOnly:true,sourceSha256:sha(ref),
    weight:.35,angleCount:metric.length,frames:60,fps:30,joints:77,skeleton:'somaskel77',
    angles:metric.map(key=>({metric:key,p05Degrees:10,p50Degrees:25,p95Degrees:40,spanDegrees:30}))};
  const key={type:'fullbody',sourceFrame:0,targetFrame:10,maxDistanceMetres:.05,maxRotationDegrees:10};
  const audition={schema:'ruyi.motion.audition.v1',status:'passed',count:1,eligibleCount:1,recommendedIndex:1,
    reviewRequired:true,reference,
    pinTargets:{sourceSha256:sha(pin),frames:90,fps:30,skeleton:'somaskel77',keys:[key]},
    candidates:[{index:1,sha256:sha(clip),frames:60,fps:30,joints:77,status:'passed',eligible:true,
      checks:{criteria:'passed'},score:90,selectionScore:76,issueCount:0,issues:[],
      metrics:{pinTargets:[{status:'passed',distanceMetres:.01,rotationDegrees:1,
        velocityGapMetresPerSecond:null,angularGapDegreesPerSecond:null,reason:null}]},
      reference:{status:'compared',score:50,phaseOffsetFraction:0,
        components:{pose:50,dynamics:50,tempo:50,phase:50,support:null}}}]};
  const read=(sources,edit=()=>{},request)=>{
    const v=structuredClone(audition);
    edit(v);
    return a.audition({sources,sourceHashes,...(request?{request}:{}),audition:v},{},
      require('node:util').isDeepStrictEqual);
  };
  const good=read([clip,pin,ref]);
  assert(good);
  assert.equal(good.reference.sourceSha256,sha(ref));
  assert.equal(good.pinTargets.sourceSha256,sha(pin));
  assert.equal(read([clip,ref,pin]),undefined);
  assert.equal(read([clip,pin]),undefined);
  // The engine de-duplicates by path, so the pin source may also be the reference.
  const same=read([clip,ref],v=>v.pinTargets.sourceSha256=sha(ref));
  assert(same);
  assert.equal(same.reference.sourceSha256,sha(ref));
  assert.equal(same.pinTargets.sourceSha256,sha(ref));
  assert(read([clip,ref],v=>v.pinTargets.sourceSha256=sha(ref),
    {reference:ref,criteria:{pinTargets:{source:ref,keys:[key]}}}));
  assert.equal(read([clip,ref],v=>v.pinTargets.sourceSha256=sha('elsewhere')),undefined);
});

test('pose pin auditions accept only the engine out-of-range exemption without pin metrics',()=>{
  const {RuyiMotionAssessment:a,RuyiMotionPhases:ph}=app;
  const source='jobs/'+sha('pin-exempt').slice(0,32)+'/motion.npz',digest=sha(source);
  const sourceHashes={[source]:digest};
  const key={type:'fullbody',sourceFrame:0,targetFrame:10,maxDistanceMetres:.05,maxRotationDegrees:10};
  const pinTargets={sourceSha256:digest,frames:60,fps:30,skeleton:'somaskel77',keys:[key]};
  const plan=[{startFrame:0,endFrame:30},{startFrame:30,endFrame:60}];
  const phased=edit=>{
    const issue={phaseIndex:2,metric:'phaseWindow',value:null,action:'missing_evidence',frames:null};
    const phases=[
      {index:1,startFrame:0,endFrame:30,status:'passed',checks:{criteria:'passed'},metrics:{},issues:[],issueCount:0},
      {index:2,startFrame:30,endFrame:60,status:'inconclusive',checks:{criteria:'inconclusive'},metrics:{},
        issues:[structuredClone(issue)],issueCount:1}
    ];
    const row={index:1,sha256:digest,frames:30,fps:30,joints:77,status:'inconclusive',eligible:false,
      checks:{phases:'inconclusive'},score:null,issueCount:1,issues:[structuredClone(issue)],metrics:{},phases};
    const audition={schema:'ruyi.motion.audition.v1',status:'inconclusive',count:1,eligibleCount:0,recommendedIndex:null,
      reviewRequired:true,phaseCount:2,phasesSha256:ph.digest(plan),pinTargets,candidates:[row]};
    edit?.(row,audition);
    return a.audition({sources:[source],sourceHashes,audition:{...audition,pinTargets:structuredClone(pinTargets)}},{},
      require('node:util').isDeepStrictEqual);
  };
  const good=phased();
  assert(good);
  assert.equal(good.candidates[0].issues[0].metric,'phaseWindow');
  for (const edit of [
    (row,audition)=>{row.metrics={maxRootAcceleration:5};},
    row=>{row.checks.criteria='inconclusive';},
    row=>{row.issues[0].metric='pinTargets';},
    row=>{row.issues[0].action='review_ground';},
    row=>{delete row.phases;},
    (row,audition)=>{delete audition.phaseCount;delete audition.phasesSha256;}
  ]) assert.equal(phased(edit),undefined,edit.toString());
  const nonPhased=(issues,issueCount=issues.length)=>{
    const row={index:1,sha256:digest,frames:60,fps:30,joints:77,status:'inconclusive',eligible:false,
      checks:{},score:null,issueCount,issues,metrics:{}};
    const audition={schema:'ruyi.motion.audition.v1',status:'inconclusive',count:1,eligibleCount:0,recommendedIndex:null,
      reviewRequired:true,pinTargets:structuredClone(pinTargets),candidates:[row]};
    return a.audition({sources:[source],sourceHashes,audition},{},require('node:util').isDeepStrictEqual);
  };
  const missing={metric:'pathMinMetres',action:'missing_evidence',value:null,limit:0,frames:null};
  assert(nonPhased([missing]));
  assert.equal(nonPhased([missing,{...missing,metric:'speedMin'}]),undefined);
});

test('pose pin auditions bind one approved 30 fps somaskel master and reject an unbound source',()=>controlled(async(c,sent)=>{
  const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  fields.criteria.properties.pinTargets={type:'object'};
  const sample=async(label,digest=sha(label),skeleton='somaskel77')=>{
    const row=complete(sha('pin-take/'+label).slice(0,32),digest);
    Object.assign(row.rlink.artifacts[0],{fidelity:'generated',skeleton,candidate:1});
    return (await status(row,c)).rlink.artifacts[0];
  };
  const candidate=await sample('candidate'),pin=await sample('pin'),wrong=await sample('wrong',sha('wrong'),'smplx22');
  const keys=[{type:'fullbody',sourceFrame:10,targetFrame:20,maxDistanceMetres:.05,maxRotationDegrees:10},
    {type:'left-hand',sourceFrame:5,targetFrame:30,maxDistanceMetres:.03,
      join:{order:'source_then_target',maxVelocityGapMetresPerSecond:1}}];
  const request={activity:'walk',seconds:2,refs:[candidate.ref],
    criteria:{pinTargets:{source:pin.path,keys}},budget:{generations:0}};
  const unknown=await getBrief({...request,criteria:{pinTargets:{source:'jobs/'+sha('missing-pin').slice(0,32)+'/motion.npz',keys}}},c);
  assert.equal(unknown.stage,'blocked',JSON.stringify(unknown));
  assert(unknown.reasons.includes('pin_source_unavailable'));
  const wrongRig=await getBrief({...request,criteria:{pinTargets:{source:wrong.path,keys}}},c);
  assert.equal(wrongRig.stage,'blocked',JSON.stringify(wrongRig));
  assert(wrongRig.reasons.includes('unsupported_rig'));
  assert.equal((await getBrief({...request,criteria:{pinTargets:{source:pin.path,sourceFps:30,keys}}},c)).ok,false);
  const plan=await getBrief(request,c);
  assert.equal(plan.stage,'audition',JSON.stringify(plan));
  assert.deepEqual(plan.next.arguments.motions,[candidate.path]);
  delete fields.criteria.properties.pinTargets;
  assert.equal((await runner(plan,c)).ok,false);
  assert.equal(sent.filter(s=>s.name!=='kimodo_status').length,0);
  fields.criteria.properties.pinTargets={type:'object'};
  assert((await runner(plan,c)).ok);
  const job=sent.at(-1);
  assert.equal(job.name,'motion_audition');
  assert.deepEqual(job.args.expectedSources,{[candidate.path]:candidate.sha256,[pin.path]:pin.sha256});
  assert.deepEqual(job.args.criteria.pinTargets,{source:pin.path,keys});
  const next=await getBrief({id:plan.briefId},c);
  assert.equal(next.stage,'review',JSON.stringify(next));
  assert.equal(next.next.tool,'kimodo_review');
}));

test('pose pin sources must be delivered non-legacy masters',()=>controlled(async(c,sent)=>{
  const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  fields.criteria.properties.pinTargets={type:'object'};
  const sample=async(label,digest=sha(label))=>{
    const row=complete(sha('pin-delivery/'+label).slice(0,32),digest);
    Object.assign(row.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77',candidate:1});
    return (await status(row,c)).rlink.artifacts[0];
  };
  const candidate=await sample('candidate');
  const dir=storeOf(c.workingDir);
  const identity=JSON.parse(fs.readFileSync(path.join(dir,candidate.ref.split(':')[1]+'.json'),'utf8')).identity;
  assert(identity);
  const keys=[{type:'left-hand',sourceFrame:5,targetFrame:20,maxDistanceMetres:.05}];
  const pinRow=(label,state,legacy)=>{
    const jobId=sha('pin-fake-job/'+label).slice(0,32);
    const run=sha(identity+'/'+jobId).slice(0,32);
    const artifact={ref:'rlink:'+run+':0',path:'jobs/'+jobId+'/01/motion.npz',type:'motion.clip',role:'master',
      sha256:sha('pin-fake-bytes/'+label),bytes:1024,frames:60,fps:30,joints:77,skeleton:'somaskel77',
      fidelity:'generated',candidate:1};
    const stored={schema,identity,profile:'motion',run,jobId,state,operation:'kimodo_generate',legacy,
      artifacts:[artifact],checks:[{name:'artifact_integrity',status:'passed'}],digest:sha(JSON.stringify([artifact]))};
    fs.writeFileSync(path.join(dir,run+'.json'),JSON.stringify(stored));
    return artifact.path;
  };
  for (const [label,source] of [
    ['legacy',pinRow('legacy','done',true)],
    ['undelivered',pinRow('running','running',false)]
  ]) {
    const result=await getBrief({activity:'walk',refs:[candidate.ref],
      criteria:{pinTargets:{source,keys}},budget:{generations:0}},c);
    assert.equal(result.stage,'blocked',label+' '+JSON.stringify(result));
    assert(result.reasons.includes('pin_source_unavailable'),label+' '+JSON.stringify(result));
    assert.equal(result.next,undefined,label);
  }
  assert.equal(sent.filter(x=>x.name!=='kimodo_status').length,0);
}));

test('a pose pin source may also be the separately bound style reference',()=>controlled(async(c,sent)=>{
  const fields=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  fields.criteria.properties.pinTargets={type:'object'};
  const sample=async(label,digest=sha(label))=>{
    const row=complete(sha('pin-reference/'+label).slice(0,32),digest);
    Object.assign(row.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77',candidate:1});
    return (await status(row,c)).rlink.artifacts[0];
  };
  const candidate=await sample('candidate'), pin=await sample('pin');
  const keys=[{type:'left-hand',sourceFrame:5,targetFrame:20,maxDistanceMetres:.05}];
  const original=client.callTool;
  client.callTool=async(name,args)=>{
    const res=await original(name,args);
    if (name!=='motion_audition' || !args.reference) return res;
    const metric=['leftElbowFlexion','rightElbowFlexion','leftKneeFlexion','rightKneeFlexion',
      'trunkLean','pelvisTilt','shoulderTilt','shoulderPelvisYaw'];
    const a=res.rlink.audition;
    a.reference={schema:'ruyi.motion.reference.v1',status:'ready',advisoryOnly:true,
      sourceSha256:args.expectedSources[args.reference],weight:.35,angleCount:metric.length,
      frames:60,fps:30,joints:77,skeleton:'somaskel77',
      angles:metric.map(key=>({metric:key,p05Degrees:10,p50Degrees:25,p95Degrees:40,spanDegrees:30}))};
    for (const item of a.candidates) {
      item.selectionScore=76;
      item.reference={status:'compared',score:50,phaseOffsetFraction:0,
        components:{pose:50,dynamics:50,tempo:50,phase:50,support:null}};
    }
    return res;
  };
  const request={activity:'walk',seconds:2,refs:[candidate.ref],referenceRef:pin.ref,
    criteria:{pinTargets:{source:pin.path,keys}},budget:{generations:0}};
  const plan=await getBrief(request,c);
  assert.equal(plan.stage,'audition',JSON.stringify(plan));
  assert.equal(plan.reference.sha256,pin.sha256);
  assert.deepEqual(plan.next.arguments.motions,[candidate.path]);
  assert((await runner(plan,c)).ok);
  const job=sent.at(-1);
  assert.equal(job.name,'motion_audition');
  assert.equal(job.args.reference,pin.path);
  assert.deepEqual(job.args.expectedSources,{[candidate.path]:candidate.sha256,[pin.path]:pin.sha256});
  assert.deepEqual(job.args.criteria.pinTargets,{source:pin.path,keys});
  const next=await getBrief({id:plan.briefId},c);
  assert.equal(next.stage,'review',JSON.stringify(next));
}));

test('a set checks every pin source before any audition spends budget',()=>controlled(async(c,sent)=>{
  const ref=await inventory(c,'set-pin');
  const missing='jobs/'+sha('missing-set-pin').slice(0,32)+'/motion.npz';
  const keys=[{type:'left-hand',sourceFrame:5,targetFrame:20,maxDistanceMetres:.05}];
  const actions=[{activity:'walk',seconds:2},
    {activity:'run',seconds:2,criteria:{pinTargets:{source:missing,keys}}}];
  const plan=await getBrief({actions,refs:[ref],budget:{generations:0}},c);
  assert.equal(plan.stage,'blocked',JSON.stringify(plan));
  assert(plan.reasons.includes('pin_source_unavailable'),JSON.stringify(plan));
  assert.equal(plan.blockers.find(b=>b.activity==='run')?.reason,'pin_source_unavailable');
  assert.equal(plan.next,undefined);
  assert.equal(plan.budget.used.auditions,0);
  assert.equal(sent.filter(x=>x.name!=='kimodo_status').length,0);
}));

test('motion coach shows pin units only when an audition carries pin targets',()=>{
  const coach=app.RuyiMotionCoach, problem=(code,error)=>({ok:false,code,error});
  const base={status:'passed',count:1,eligibleCount:1,recommendedIndex:1,briefId:'a'.repeat(64),
    candidates:[{index:1,ref:'rlink:'+'b'.repeat(32)+':0',sha256:'c'.repeat(64),status:'passed',score:90,
      eligible:true,issueCount:0,issues:[],metrics:{}}]};
  const plain=coach.describe({audition:structuredClone(base)},'motion',problem);
  assert(plain.audition && plain.units===undefined);
  const reference={status:'compared',reason:null,ref:'rlink:'+'d'.repeat(32)+':0',sourceSha256:'e'.repeat(64),
    weight:.35,advisoryOnly:true,skeleton:'somaskel77',frames:60,fps:30,angles:[]};
  const referenced=coach.describe({audition:{...structuredClone(base),reference}},'motion',problem);
  assert(referenced.units && referenced.units.axes && !Object.hasOwn(referenced.units,'pins'));
  const pin={sourceSha256:'f'.repeat(64),frames:60,fps:30,skeleton:'somaskel77',
    keys:[{type:'left-hand',sourceFrame:5,targetFrame:20,maxDistanceMetres:.05}]};
  const pinned=coach.describe({audition:{...structuredClone(base),pinTargets:pin}},'motion',problem);
  assert(pinned.units && typeof pinned.units.pins==='string' && pinned.units.pins.includes('criteria.pinTargets'));
  assert(typeof coach.guide.pins==='string');
  const analysis=coach.describe({analysis:{skeleton:'somaskel77',sourceStart:0,sourceEnd:60,fps:30,status:'passed',
    numericStatus:'passed',metrics:{},issues:[],biomechanics:{}}},'motion',problem);
  assert(analysis.units && analysis.units.axes && !Object.hasOwn(analysis.units,'pins'));
});

test('single-step evidence needs a complete takeoff and landing plus the stance foot, not alternating gait',()=>{
  const {RuyiMotionPhases:phase,RuyiMotionAssessment:a}=app;
  const source='jobs/'+sha('step').slice(0,32)+'/01/motion.npz',digest=sha('step-performer');
  const plan=[{startFrame:0,endFrame:30,criteria:{framesMin:30}},
    {startFrame:30,endFrame:75,criteria:{stepsMin:1,stepsMax:1},intent:'step'}];
  const signals={...motionCue().signals,forwardFraction:.72,stepFoot:'right',takeoffFrame:41,landingFrame:64,
    swingLiftMetres:.05,swingTravelMetres:.47,stanceDriftMetres:.005};
  const sample=plan.map(({startFrame,endFrame},i)=>({index:i+1,startFrame,endFrame,status:'passed',
    checks:{criteria:'passed'},metrics:i?{steps:1,stepFrames:[64],stepSupportStatus:'estimated',stepContext:'source_2off_2on_v1'}:
    {frames:30},issues:[],issueCount:0}));
  sample[1].intent={activity:'step',status:'supported',score:90,reasons:['single_step'],signals};
  const read=(edit=()=>{})=>{
    const row={index:1,sha256:digest,frames:75,fps:30,joints:77,status:'passed',eligible:true,
      checks:{phases:'passed'},score:95,issueCount:0,issues:[],metrics:{},phases:structuredClone(sample),phaseIntentStatus:'supported'};
    const audition={schema:'ruyi.motion.audition.v1',status:'passed',count:1,phaseCount:2,phasesSha256:phase.digest(plan),
      eligibleCount:1,recommendedIndex:1,reviewRequired:true,candidates:[row]};
    edit(row.phases[1].intent.signals,row.phases[1].intent,row,audition);
    return a.audition({sources:[source],sourceHashes:{[source]:digest},audition},{},app.RuyiMotionEvidence.sameSettings);
  };
  const actual=read();
  assert(phase.matches(actual,plan));
  assert.equal(phase.matches(actual,[plan[0],{...plan[1],intent:'walk'}]),false);
  const brief=phase.report(actual.candidates[0])[1];
  assert.equal(brief.step.stepFoot,'right');
  assert.equal(brief.step.takeoffFrame,41);
  assert.equal(brief.step.landingFrame,64);
  assert.equal(brief.step.stanceDriftMetres,.005);
  assert.deepEqual(brief.stepFrames,[64]);
  for (const change of [{landingFrame:63},{takeoffFrame:62},{takeoffFrame:18},{stepFoot:null},{stepFoot:'both'},
    {stanceDriftMetres:-.001},{swingLiftMetres:0},{swingTravelMetres:null},{text:'hidden'}])
    assert(!read(s=>Object.assign(s,change)),JSON.stringify(change));
  for (const edit of [s=>delete s.stepFoot,(_,v)=>v.score=80,(_,v)=>v.reasons=['subtle_step'],
    (_,v)=>v.reasons=['single_step','missing_evidence'],(_,v)=>v.activity='walk',
    (_,v,c)=>c.phases[1].checks={},(_,v,c)=>delete c.phases[1].metrics.steps])
    assert.equal(read(edit),undefined);
  const weak=read((s,v,c)=>{
    v.score=55;
    v.status=c.phaseIntentStatus='weak';
    v.reasons=['subtle_step'];
  });
  assert.equal(weak.candidates[0].phases[1].intent.score,55);
  const uncertain=read((s,v,c)=>{
    for (const k of phase.stepKeys) s[k]=null;
    v.score=null;
    v.status=c.phaseIntentStatus='inconclusive';
    v.reasons=['step_window'];
  });
  assert.deepEqual(phase.report(uncertain.candidates[0])[1].step,{reason:'step_window'});
});

test('a one-step phase checks engine support before paying and cannot accept another step count',()=>controlled(async(c,sent)=>{
  const step={activity:'step',seconds:1.5};
  const phases=[step,{activity:'idle',seconds:1.5}];
  const cues=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties.phases.items.properties;
  assert.match((await getBrief({phases},c)).error,/cannot verify the requested .*step counts/);
  cues.intent={enum:['walk','step','idle']};
  const draft=await getBrief({phases},c);
  assert.equal(draft.stage,'generate');
  assert.equal(draft.sequence.phases[0].activity,'step');
  delete cues.intent;
  assert.match(draft.next.arguments.segments[0].text,/steps forward once/);
  assert.equal((await runner(draft,c)).ok,false);
  assert.equal(sent.length,0);
  for (const criteria of [{stepsMin:0},{stepsMax:2},{stepsMin:2,stepsMax:2},{stepsMin:1,stepsMax:null}])
    assert.equal((await getBrief({phases:[{...step,criteria},phases[1]]},c)).ok,false);
  const classic=await getBrief({phases:[{activity:'walk',seconds:1.5,criteria:{stepsMin:1,stepsMax:1}},phases[1]]},c);
  assert.notEqual(classic.briefId,draft.briefId);
  cues.intent={enum:['walk','step','idle']};
  assert((await runner(draft,c)).ok);
  const next=await getBrief({id:draft.briefId},c);
  assert.equal(next.stage,'audition',JSON.stringify(next));
  await runner(next,c);
  const args=sent.find(s=>s.name==='motion_audition').args;
  assert.equal(args.phases[0].intent,'step');
  assert.deepEqual(args.phases[0].criteria,{stepsMin:1,stepsMax:1});
  // A legacy-style response with only a walking score is insufficient.
  assert.equal((await getBrief({id:draft.briefId},c)).stage,'stop');
}));

test('continuous take binds the whole plan and pays for only the missing review windows',()=>controlled(async(c,sent)=>{
  const phases=[{activity:'walk',seconds:2},{activity:'run',seconds:2},{activity:'stop',seconds:2},
    {activity:'turn',seconds:2},{activity:'general',seconds:2}];
  const request={phases,steps:12,budget:{reviews:2},transition:7};
  const plan=await getBrief(request,c);
  assert.equal(plan.stage,'generate',JSON.stringify(plan));
  assert.deepEqual(plan.sequence.phases.map(p=>p.startFrame),[0,60,120,180,240]);
  assert.equal(plan.estimate.frameSteps,3600);
  assert.equal(plan.estimate.reviewsNeeded,2);
  assert.equal(plan.next.arguments.segments.length,5);
  const engine=client.tools.find(t=>t.name==='motion_audition').inputSchema.properties;
  const support=engine.phases;
  delete engine.phases;
  assert.equal((await runner(plan,c)).ok,false);
  engine.phases=support;
  assert.equal((await runner(plan,c,{segments:plan.next.arguments.segments.slice().reverse()})).ok,false);
  assert.equal(sent.length,0);
  const resume=()=>getBrief({id:plan.briefId},c);
  await runner(plan,c);
  assert.equal(sent[0].args.promptBatch,undefined);
  assert.equal(sent[0].args.transition,7);
  assert.equal(sent[0].args.samples,1);
  const pending=await resume();
  if (pending.stage==='resume') await runner(pending,c);
  const evaluate=await resume();
  assert.equal(evaluate.stage,'audition',JSON.stringify(evaluate));
  await runner(evaluate,c);
  const spec=sent.find(r=>r.name==='motion_audition').args;
  assert.equal(spec.intent,undefined);
  assert.equal(spec.phases[4].criteria.framesMin,60);
  assert.equal(spec.criteria.framesMax,300);
  const first=await resume();
  assert.equal(first.stage,'review',JSON.stringify(first));
  assert.equal(first.audition.phases.length,5);
  assert.equal(first.next.arguments.seconds,8);
  await runner(first,c);
  const second=await resume();
  assert.equal(second.stage,'review',JSON.stringify(second));
  assert.deepEqual(second.coverage.pending,[{startFrame:240,endFrame:300}]);
  assert.equal(second.next.arguments.start,8);
  assert.equal(second.next.arguments.seconds,2);
  const altered=await runner(second,c,{start:0});
  assert.equal(altered.ok,false);
  assert.match(altered.error,/Nothing was submitted.* Restore: start\.$/);
  assert.match((await runner(second,c,{seed:987654})).error,/ Remove: seed\.$/);
  await runner(second,c);
  const ready=await resume();
  assert.equal(ready.stage,'ready',JSON.stringify(ready));
  assert.equal(ready.coverage.full,true);
  assert.deepEqual(ready.previews.map(r=>[r.startFrame,r.endFrame]),[[0,240],[240,300]]);
  assert.equal(ready.preview.full,false);
  assert.equal(ready.budget.used.reviews,2);
  assert.equal(ready.budget.used.generations,1);
  assert.deepEqual((await getBrief(request,c)).budget,ready.budget);
  assert.equal(sent.filter(x=>x.name==='kimodo_review').length,2);
}));

test('a short final preview never drops a frame or silently authorizes extra work',()=>controlled(async(c,sent)=>{
  const plan=await getBrief({phases:[{activity:'general',seconds:4},{activity:'general',seconds:4.04}]},c);
  assert.equal(plan.sequence.frames,241);
  let step=plan;
  for (let i=0;step.next && i<6;i++) {
    await runner(step,c);
    step=await getBrief({id:plan.briefId},c);
  }
  assert.equal(step.stage,'stop',JSON.stringify(step));
  assert.deepEqual(step.reasons,['preview_incomplete','insufficient_budget']);
  assert.equal(step.budget.used.reviews,1);
  assert.equal(step.coverage.reviewedFrames,238);
  assert.equal(step.coverage.full,false);
  assert.deepEqual(step.coverage.pending,[{startFrame:238,endFrame:241}]);
  assert.equal(sent.filter(x=>x.name==='kimodo_review').length,1);
}));

test('phase preflight rejects impossible windows, conflicting goals and hidden generation scope',()=>controlled(async(c,sent)=>{
  const phases=[{activity:'walk',seconds:2,criteria:{stepsMin:2,stepsMax:2}},
    {activity:'interaction',seconds:1,gesture:'wave',hand:'left'}];
  const result=await getBrief({phases},c);
  assert.equal(result.stage,'generate',JSON.stringify(result));
  assert.match(result.next.arguments.segments[0].text,/exactly 2 distinct steps/);
  assert.match(result.next.arguments.segments[1].text,/left hand/);
  assert.equal(result.sequence.phases[1].hand,'left');
  const changed=await getBrief({phases:[phases[0],{...phases[1],hand:'right'}]},c);
  assert.notEqual(changed.briefId,result.briefId);
  const bound={joint:'body',mode:'inside',radiusMetres:.2,boxMin:[0,0,0],boxMax:[1,1,1]};
  const blocked=await getBrief({phases:[phases[0],{...phases[1],space:[bound,{...bound,boxMin:[2,2,2],boxMax:[3,3,3]}]}]},c);
  assert.equal(blocked.stage,'blocked',JSON.stringify(blocked));
  assert.equal(blocked.phaseBlockers[0].index,2);
  const outside=[phases[0],{...phases[1],space:[{...bound,startFrame:59}]}];
  for (const extra of [{phases:outside},{activity:'general'},{seconds:3},{transition:30},{loopMode:'travel'},
    {phases:phases.slice(0,1)},{phases:Array(9).fill(phases[0])},{phases:Array(4).fill({activity:'run',seconds:9})},
    {samples:7,phases:phases.concat(phases)},{phases:[phases[0],{...phases[1],gesture:'look-up'}]}])
    assert.equal((await getBrief({phases,...extra},c)).ok,false,JSON.stringify(extra));
  assert.equal((await getBrief({phases},c,'a hidden custom prompt')).ok,false);
  assert.equal(sent.length,0);
}));

// Let the inert engine deliver every requested sample, and fail the ones a
// test names on the sink that its second phase asks for.
function delivering(cache) {
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name==='kimodo_generate') {
      const done=cache.get(out.id),[master]=done.rlink.artifacts;
      done.rlink.artifacts=Array.from({length:args.samples},(_,i)=>({...master,candidate:i+1,
        path:'jobs/'+out.id+'/0'+(i+1)+'/motion.npz',sha256:sha(out.id+'version'+i)}));
      done.files=done.rlink.artifacts.map(a=>a.path);
    }
    if (name==='kimodo_review') cache.set(out.id,out);
    return out;
  };
}
function versioned(cache,missed=()=>true) {
  delivering(cache);
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name==='motion_audition') {
      const {audition}=out.rlink;
      for (const row of audition.candidates) {
        const phase=row.phases[1], fails=missed(row.index,args.motions[row.index-1]);
        phase.metrics.riseMetres=fails?-.02:-.15;
        Object.assign(row.phases[0].metrics,{steps:2,stepFrames:[12,22],stepSupportStatus:'estimated'});
        if (!fails) continue;
        const issue={phaseIndex:2,metric:'riseMaxMetres',action:'review_intent',value:-.02,limit:-.1,frames:null};
        Object.assign(phase,{status:'failed',checks:{criteria:'failed'},issueCount:1,issues:[issue]});
        Object.assign(row,{status:'failed',eligible:false,issueCount:1,issues:[issue]});
        row.checks.phases='failed';
      }
      audition.candidates.sort((a,b)=>Number(b.eligible)-Number(a.eligible) || b.score-a.score);
      audition.eligibleCount=audition.candidates.filter(x=>x.eligible).length;
      audition.recommendedIndex=audition.candidates.find(x=>x.eligible)?.index??null;
      audition.status=audition.eligibleCount?'passed':'failed';
      out.rlink.checks[1].status=audition.status;
    }
    return out;
  };
}
const windup=(seconds=1)=>[{activity:'walk',seconds,criteria:{stepsMin:2,stepsMax:2}},
  {activity:'general',seconds,prompt:'The person halts and the whole body drops low.',criteria:{riseMaxMetres:-.1}},
  {activity:'general',seconds,prompt:'The person settles in a guarded crouch'}];
async function until(id,c,stop,first) {
  let step;
  if (first) assert((await runner(first,c)).ok,JSON.stringify(first));
  for (let n=0;n<14;n++) {
    step=await getBrief({id},c);
    if (!step.next || stop?.(step)) return step;
    assert((await runner(step,c)).ok,JSON.stringify(step));
  }
  return step;
}

test('phase text replaces only its own template, fits the engine limit and changes the brief identity',()=>controlled(async(c,sent)=>{
  const phases=windup(),plan=await getBrief({phases},c);
  assert.equal(plan.stage,'generate',JSON.stringify(plan));
  assert.equal(plan.next.promptRequired,false);
  const [walk,drop,settle]=plan.next.arguments.segments.map(s=>s.text);
  assert.match(walk,/walks forward.*exactly 2 distinct steps/);
  assert.equal(drop,phases[1].prompt);
  assert.equal(settle,phases[2].prompt);
  assert.deepEqual(plan.sequence.phases.map(p=>p.customPrompt),[undefined,true,true]);
  assert(!JSON.stringify(plan.sequence).includes('promptHash'));
  const swap=(i,prompt)=>phases.map((p,n)=>n===i?{...p,prompt}:p);
  const ids=new Set([plan.briefId]);
  for (const v of [swap(1,'The person halts and kneels.'),swap(0,'The person walks on.'),
    phases.map(({prompt,...p})=>p),[phases[0],{...phases[1],prompt:phases[2].prompt},{...phases[2],prompt:phases[1].prompt}]]) {
    const other=await getBrief({phases:v},c);
    assert.equal(other.stage,'generate',JSON.stringify(other));
    ids.add(other.briefId);
  }
  assert.equal(ids.size,5);
  assert.equal((await getBrief({phases:swap(1,'  '+phases[1].prompt+' ')},c)).briefId,plan.briefId);
  for (const bad of ['','   ','two\nlines','two\rlines','nul\0',42,null,'x'.repeat(app.RuyiMotionSequence.promptMax+1)]) {
    const refused=await getBrief({phases:swap(1,bad)},c);
    assert.equal(refused.ok,false,JSON.stringify(bad));
    assert.match(refused.error,/^brief\.phases\[1\](?:\.prompt)? must be /);
  }
  assert.equal((await getBrief({phases},c,'A top-level prompt.')).ok,false);
  // The sentence keeps its own words. Gesture, held hand and counted cues
  // follow it, and the longest combination is never cut at 512.
  const {compile,generate,promptMax}=app.RuyiMotionSequence,longest='x'.repeat(promptMax);
  const text=rows=>generate(compile({phases:rows,style:'restrained'},{},sha),1,0,rows.map(p=>p.prompt)).segments.map(s=>s.text);
  const hail=text([{activity:'run',seconds:1,gesture:'stop-hand',hand:'left',prompt:'The person jogs forward with relaxed arm swing'},
    {activity:'turn',seconds:1,gesture:'look-up',prompt:longest,criteria:{stepsMin:9600,stepsMax:9600,
      turnMinDegrees:60,turnMaxDegrees:90,forwardMaxFraction:-.1}},
    {activity:'general',seconds:1,gesture:'lower-hand',hand:'left'}]);
  assert.match(hail[0],/^The person jogs forward with relaxed arm swing\. The person raises the left hand/);
  assert(hail[1].startsWith(longest+'. The person lifts the head') && hail[1].includes('Keep the left hand raised'));
  assert.equal((await getBrief({phases:swap(1,longest)},c)).ok,true);
  const extremes=[];
  for (const gesture of ['stop-hand','look-up',undefined]) for (const extra of [{grip:{distanceMetres:.4,toleranceMetres:.1}},{}])
    extremes.push({activity:'turn',seconds:1,prompt:longest,...(gesture?{gesture}:{}),criteria:{...extra,stepsMin:9600,
      stepsMax:9600,turnMinDegrees:60,turnMaxDegrees:90,forwardMaxFraction:-.1},
      targets:[{joint:'right-hand',frame:40,position:[0,1,0]}]});
  for (const row of extremes) {
    const hold=hand=>[{activity:'idle',seconds:.5+.5,gesture:'stop-hand',hand},{activity:'idle',seconds:1,gesture:'lower-hand',hand}];
    const [lift,lower]=hold('left'),[lift2,lower2]=hold('right');
    const rows=[lift,{...lift2,seconds:1},row,lower,lower2].map((p,i)=>i===2?{...p,targets:[{...row.targets[0],frame:70}]}:p);
    const [,,worst]=text(rows);
    assert(worst.length<512 && /Reach with the right hand\.$/.test(worst),worst.length+' '+worst.slice(-60));
  }
  assert.equal(sent.length,0);
}));

test('phase text is required again on resume, checked per phase at submission and never written down',()=>controlled(async(c,sent)=>{
  const phases=windup(),plan=await getBrief({phases},c),id=plan.briefId;
  const bare=await getBrief({id},c);
  assert.equal(bare.next.promptRequired,true);
  assert.deepEqual(bare.next.promptPhases,[2,3]);
  assert.deepEqual(bare.next.arguments.segments.map(s=>!!s.text),[true,false,false]);
  assert.deepEqual(bare.next.arguments.rlinkBrief,plan.next.arguments.rlinkBrief);
  assert.deepEqual((await getBrief({phases},c)).next,plan.next);
  const segments=plan.next.arguments.segments;
  const change=(i,text)=>segments.map((s,n)=>n===i?{...s,text}:s);
  for (const wrong of [change(1,'The person halts.'),change(2,''),change(0,'The person strolls.'),change(1,undefined),
    [segments[0],segments[2],segments[1]],segments.slice(0,2),bare.next.arguments.segments,
    change(2,segments[2].text+'.'),undefined,[null,null,null]])
    assert.equal((await runner(plan,c,{segments:wrong})).ok,false,JSON.stringify(wrong));
  assert.equal(sent.length,0);
  // The text may come back in the empty slots instead of in a new plan.
  assert((await runner(bare,c,{segments})).ok);
  assert.deepEqual(sent[0].args.segments.map(s=>s.text).slice(1),[phases[1].prompt,phases[2].prompt+'.']);
  const finish=await until(id,c);
  assert.equal(finish.sequence.phases[1].customPrompt,true);
  assert(finish.guidance.some(t=>/No check confirms it/.test(t)));
  const dir=storeOf(c.workingDir),names=fs.readdirSync(dir);
  assert(names.some(f=>f.startsWith('brief-'+id)));
  for (const f of names) {
    const raw=fs.readFileSync(path.join(dir,f),'utf8');
    for (const p of phases) if (p.prompt) assert(!raw.includes(p.prompt) && !raw.includes('guarded crouch'),f);
  }
  const claim=JSON.parse(fs.readFileSync(path.join(dir,'brief-'+id+'-01.json'),'utf8'));
  assert.deepEqual(claim.plan.intent.sequence.phases.map(p=>p.promptHash),[undefined,...phases.slice(1).map(p=>sha(p.prompt))]);
}));

test('a take described in words is never swapped for unrelated stock, and an edit takes no phase text',()=>controlled(async(c,sent)=>{
  const old=complete(sha('same-length').slice(0,32));
  Object.assign(old.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77',frames:90});
  const {ref}=(await status(old,c)).rlink.artifacts[0];
  const phases=windup(),plain=phases.map(({prompt,...p})=>p);
  assert.equal((await getBrief({phases:plain},c)).stage,'audition');
  const worded=await getBrief({phases},c);
  assert.equal(worded.stage,'generate');
  assert.equal(worded.matches.length,0);
  assert.equal((await getBrief({phases,refs:[ref]},c)).stage,'audition');
  const patch={startFrame:30,endFrame:60,bodyPart:'fullbody',strength:.5,blendFrames:4};
  client.tools.find(t=>t.name==='kimodo_generate').inputSchema.properties.replaceRange={};
  const edit={refs:[ref],patch};
  assert.equal((await getBrief({phases:plain,...edit},c,'The body sinks.')).stage,'generate');
  assert.equal((await getBrief({phases,...edit},c,'The body sinks.')).ok,false);
  assert.equal(sent.filter(x=>x.name!=='kimodo_status').length,0);
}));

test('showAll previews every draft in order and never makes a missed one ready',()=>controlled(async(c,sent,cache)=>{
  versioned(cache);
  const request={phases:windup(),samples:4,showAll:true,returnNext:true,budget:{repairs:0},limits:{maxRootStepMetres:1}};
  const plan=await getBrief(request,c),id=plan.briefId;
  assert.deepEqual([plan.budget.limits.candidates,plan.budget.limits.reviews,plan.estimate.candidates],[4,4,4]);
  assert.notEqual((await getBrief({...request,showAll:false},c)).briefId,id);
  assert.equal((await getBrief({...request,showAll:'true'},c)).ok,false);
  assert.equal((await getBrief({...request,query:'stock'},c)).ok,false);
  let step=plan;
  const seen=[];
  for (let n=0;step.next && n<12;n++) {
    if (step.stage==='compare') {
      assert.deepEqual(step.reasons,['show_all']);
      assert.equal(step.candidate,undefined);
      assert.equal(step.next.tool,'kimodo_review');
      // The ticket covers this one preview: no other source, window or tool.
      assert.equal((await runner(step,c,{start:1})).ok,false);
      assert.equal((await runner(step,c,{source:step.next.arguments.source.replace(/\/0\d\//,'/09/')})).ok,false);
      for (const tool of ['motion_editor_import','motion_compose'])
        assert.equal((await runner({next:{...step.next,tool}},c)).ok,false);
      seen.push(step.next.arguments.source.slice(-13,-11));
    }
    step=await runner(step,c);
    assert(step.ok,JSON.stringify(step));
  }
  assert.deepEqual(seen,['01','02','03','04'],JSON.stringify(step));
  assert.equal(step.stage,'stop');
  assert.deepEqual(step.reasons,['hard_failure']);
  assert.equal(step.candidate,undefined);
  assert.deepEqual(step.versions.map(v=>[v.version,v.status,v.draft,v.full,v.previews.length]),
    [1,2,3,4].map(n=>[n,'failed',true,true,1]));
  assert.deepEqual(step.versions[2].missedPhases,[{index:2,status:'failed',
    issues:[{metric:'riseMaxMetres',value:-.02,limit:-.1}]}]);
  assert.deepEqual([step.preview.version,step.preview.full],[4,true]);
  assert.match(step.guidance.join(),/Let the user choose/);
  const last=await getBrief({id},c);
  assert.equal(last.stage,'stop');
  assert.equal(last.next,undefined);
  assert.equal(last.audition.eligible,0);
  assert.equal(last.budget.used.reviews,4);
  assert.deepEqual(sent.filter(x=>x.name!=='kimodo_status').map(x=>x.name),
    ['kimodo_generate','motion_audition',...Array(4).fill('kimodo_review')]);
  // Every sample is delivered, whatever the declared repair budget.
  assert.equal(sent[0].args.samples,4);
  assert.equal(sent[0].args.quality,undefined);
  const heads=fs.readdirSync(storeOf(c.workingDir)).filter(f=>f.startsWith('track-'));
  assert.deepEqual(heads,[]);
}));

test('showAll leaves a passing version ready only after its full preview and keeps the missed ones as drafts',()=>controlled(async(c,sent,cache)=>{
  versioned(cache,index=>index!==3);
  const plan=await getBrief({phases:windup(),samples:4,showAll:true},c);
  const first=await until(plan.briefId,c,s=>s.stage==='compare',plan);
  assert.match(first.next.arguments.source,/\/03\/motion\.npz$/);
  assert.equal(first.candidate,first.versions[2].ref);
  const final=await until(plan.briefId,c);
  assert.equal(final.stage,'ready',JSON.stringify(final));
  assert.equal(final.candidate,final.versions[2].ref);
  assert.equal(final.preview.ref,final.versions[2].previews[0].ref);
  assert.deepEqual(final.versions.map(v=>v.draft),[true,true,false,true]);
  assert.equal(final.budget.used.reviews,4);
  for (const answer of [first,final]) assert.equal(await shows(answer),true);
}));

test('showAll stays inside the review budget, covers versions breadth first and can continue on existing refs',()=>controlled(async(c,sent,cache)=>{
  versioned(cache);
  const phases=windup(3);
  const plan=await getBrief({phases,samples:3,showAll:true},c);
  assert.equal(plan.budget.limits.reviews,4);
  assert(plan.guidance.some(t=>/needs 6 reviews, this budget has 4/.test(t)));
  assert.equal((await getBrief({phases,samples:3,showAll:true,budget:{reviews:5}},c)).ok,false);
  const end=await until(plan.briefId,c,undefined,plan);
  assert.equal(end.stage,'stop');
  assert.deepEqual(end.reasons,['hard_failure','versions_unseen','insufficient_budget']);
  assert.deepEqual(end.versions.map(v=>[v.full,v.previews.length]),[[true,2],[false,1],[false,1]]);
  assert.equal(sent.filter(x=>x.name==='kimodo_review').length,4);
  const few=await getBrief({phases:windup(),samples:2,showAll:true,budget:{reviews:1}},c);
  const partial=await until(few.briefId,c,undefined,few);
  assert.deepEqual(partial.versions.map(v=>v.full),[true,false]);
  assert.equal(partial.budget.used.reviews,1);
  const generated=sent.filter(x=>x.name==='kimodo_generate').length;
  const again=await getBrief({phases:windup().map(({prompt,...p})=>p),refs:partial.versions.map(v=>v.ref),showAll:true,
    budget:{generations:0,candidates:0}},c);
  const shown=await until(again.briefId,c);
  assert.equal(shown.stage,'stop');
  assert(shown.versions.every(v=>v.draft && v.full));
  assert.equal(sent.filter(x=>x.name==='kimodo_generate').length,generated);
}));

// A delivered key pose job: an edit report first, then one full master.
function keyed(id,{targets='passed',more=[],from={},ranges=[],frames=60}={}) {
  const master='jobs/'+id+'/motion.npz', report='jobs/'+id+'/edit.json';
  return {ok:true,id,state:'done',files:[report,master],
    result:{keys:{schema:'ruyi.motion.keys.v1',passed:targets==='passed' && !more.some(c=>c[1]==='failed'),warnings:[],
      body:[{frame:0,body:'pelvis 1.00 high at x 0.00 z 0.00, faces 0'}],steps:[{foot:'left',frame:18}],
      ...(more.some(c=>c[0]==='body_clearance')?{clearance:[]}:{}),
      pins:[{source:master,type:'fullbody',frames:[0,30,59]}],segments:[{text:'',seconds:2}]}},
    rlink:{schema,profile:'motion',operation:'motion_keyframe',sources:Object.keys(from),sourceHashes:from,seams:[],
      settings:{groundMetres:0,unreal:false},timeline:{fps:30,frameBase:0,endExclusive:true,blend:'smoothstep',ranges},
      checks:[...[['effector_targets',targets],...more].filter(c=>c[1]).map(([name,status])=>({name,status})),{name:'artifact_integrity',status:'passed'}],
      artifacts:[{path:report,type:'report',role:'metadata',bytes:900,sha256:sha(id+'report')},
        {path:master,type:'motion.clip',role:'master',fidelity:'native_skeleton',skeleton:'somaskel77',bytes:2048,
          sha256:sha(id+'keys'),frames,joints:77,fps:30}]}};
}

test('a key pose master is delivered, checked and reused like any other full master',()=>controlled(async(c,sent,cache)=>{
  const engine=client.callTool;
  let targets='passed';
  client.tools.push({name:'motion_keyframe',inputSchema:{properties:{poses:{},expectedSources:{},idempotencyKey:{}}}});
  client.callTool=async(name,args)=>{
    const out=name==='motion_keyframe'?keyed(sha(schema+'/motion/'+args.idempotencyKey).slice(0,32),{targets}):await engine(name,args);
    if (name!=='kimodo_status') cache.set(out.id,out);
    return out;
  };
  const author=()=>link.call(client,{serverId,toolName:'motion_keyframe'},{poses:[{frame:0,name:'PRIVATE POSE'}]},c);
  const made=await author();
  assert.deepEqual([made.ok,made.rlink.state,made.rlink.operation,made.rlink.delivery],[true,'done','motion_keyframe','engine_output'],JSON.stringify(made));
  // The pins for the next generation reach the model, the poses stay out of the ledger.
  assert.deepEqual(made.result.keys.pins[0].frames,[0,30,59]);
  const store=storeOf(c.workingDir);
  assert(!fs.readdirSync(store).some(f=>/PRIVATE POSE/.test(fs.readFileSync(path.join(store,f),'utf8'))));
  const master=made.rlink.artifacts.find(a=>a.role==='master');
  const ticket=await link.call(client,{serverId,toolName:'motion_keyframe'},{poses:[],rlinkBrief:{}},c);
  assert.equal(ticket.code,'rlink.brief');

  const brief=await getBrief({activity:'general',seconds:2,refs:[master.ref],showAll:true,budget:{generations:0,candidates:0}},c);
  assert.deepEqual([brief.stage,brief.reasons],['audition',['verify_existing']]);
  const done=await until(brief.briefId,c,undefined,brief);
  assert.deepEqual([done.stage,done.candidate],['ready',master.ref]);
  const item=(await link.inspect({action:'library'},c,config)).items.find(m=>m.ref===master.ref);
  assert.deepEqual([item.operation,item.previews.length],['motion_keyframe',1]);
  const splice=await link.inspect({action:'compose',clips:[{ref:master.ref,startFrame:0,endFrame:40}]},c,config);
  assert.deepEqual([splice.ok,splice.arguments.clips[0].source],[true,master.path]);
  assert.equal((await link.inspect({track:'car',expectedRevision:0,run:made.rlink.run,ref:master.ref,digest:made.rlink.digest},c,config,true)).ok,true);

  // A missed contact is a delivered take with a visible failed check.
  targets='failed';
  const missed=await author();
  assert.deepEqual([missed.ok,missed.rlink.state,missed.rlink.delivery],[true,'done','targets_unmet']);
  for (const extra of [{},{showAll:true}]) {
    const check=await getBrief({activity:'general',seconds:2,refs:[missed.rlink.artifacts.find(a=>a.role==='master').ref],
      budget:{generations:0,candidates:0},...extra},c);
    const end=await until(check.briefId,c,undefined,check);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview','targets_unmet']]);
    assert(end.guidance.some(t=>/targets_unmet, job [a-f0-9]{32}.*tell the user what was missed/.test(t)));
    if (extra.showAll) assert.deepEqual(end.versions.map(v=>[v.delivery,v.draft]),[['targets_unmet',false]]);
    assert.equal(await shows(end),true);
  }
  const forged=keyed('f7'.repeat(16));
  forged.rlink.checks.push({name:'outside_unchanged',status:'failed'});
  assert.equal((await status(forged,c)).rlink.state,'invalid');
}));

test('a limb out of reach or a body in an obstacle is delivered with every miss named',()=>controlled(async(c,sent,cache)=>{
  const wall=['body_clearance','failed'], far=['limb_reach','failed'], engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='kimodo_status') cache.set(out.id,out);
    return out;
  };
  for (const [n,[targets,more,codes]] of [
    ['passed',[['limb_reach','passed'],['body_clearance','passed']],[]],
    ['passed',[far],['reach_unmet']],
    [undefined,[['limb_reach','passed'],wall],['clearance_unmet']],
    ['failed',[far,wall],['targets_unmet','clearance_unmet','reach_unmet']]
  ].entries()) {
    const value=keyed(sha('keys '+n).slice(0,32),{targets,more});
    cache.set(value.id,value);
    const made=await status(value,c);
    assert.deepEqual([made.rlink.state,made.rlink.delivery],['done',codes[0]||'engine_output'],String(n));
    assert.deepEqual([made.result.keys.body[0].frame,made.result.keys.steps,'clearance' in made.result.keys],
      [0,[{foot:'left',frame:18}],more.some(m=>m[0]==='body_clearance')]);
    const refs=[made.rlink.artifacts.find(a=>a.role==='master').ref];
    for (const extra of [{},{showAll:true}]) {
      const check=await getBrief({activity:'general',seconds:2,refs,budget:{generations:0,candidates:0},...extra},c);
      const end=await until(check.briefId,c,undefined,check);
      assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview',...codes]]);
      assert.equal(end.guidance.some(t=>t.includes(' ('+codes.join(', ')+', job '+value.id+')')),codes.length>0);
      if (extra.showAll) assert.deepEqual(end.versions.map(v=>[v.delivery,v.draft]),[[codes[0],false]]);
      assert.equal(await shows(end),true);
    }
    const {constraintWarnings}=await panel('hyperlink-body.js');
    assert.equal(constraintWarnings(made.rlink).length,codes.length);
  }
  // The two checks belong to key poses. Elsewhere a failure is not understood: the files stay, nobody picks them alone.
  for (const check of [wall,far]) {
    const other=keyed(sha('other '+check[0]).slice(0,32),{more:[check]});
    other.rlink.operation='motion_compose';
    const told=(await status(other,c)).rlink;
    assert.deepEqual([told.state,told.quality_gate,told.differs,app.RuyiMotionEvidence.unprompted(told)],['done','fail',['report'],false]);
  }
}));

test('a draft of key poses was not checked, which is no missed target',()=>controlled(async(c,sent,cache)=>{
  // What engine 2.2 says about motion_keyframe with draft: solved once, nothing measured.
  const value=keyed(sha('draft').slice(0,32),{targets:'not_verified',more:[['limb_reach','not_verified'],['body_clearance','not_verified']]});
  Object.assign(value.result.keys,{draft:true,passed:false,warnings:['This is a draft']});
  for (const check of value.rlink.checks) if (check.status==='not_verified') check.reason='This is a draft. Nothing was measured.';
  cache.set(value.id,value);
  const made=await status(value,c), row=made.rlink, {missed,unprompted}=app.RuyiMotionEvidence;
  assert.deepEqual([made.ok,row.state,row.delivery,missed(row),unprompted(row)],[true,'done','draft_unchecked',['draft_unchecked'],false]);
  assert.deepEqual([made.quality_gate,made.conflicts,made.warnings.map(w=>w.kind)],['not_evaluated',[],['engine','draft_unchecked']]);
  // The page says one thing instead of three wrong ones.
  const {constraintWarnings}=await panel('hyperlink-body.js'), {hyperlinkSummary}=await panel('chat-render-primitives.js');
  assert.equal(constraintWarnings(row).length,1);
  const labels=hyperlinkSummary('toolbox_kimodo__motion_keyframe',made,key=>key,key=>key);
  assert.deepEqual(labels.filter(l=>/unmet|draft|qualityFail/i.test(l)),['hl.draftUnchecked']);
  // The engine makes nothing out of a draft and does not audition it either. A plan says so before it spends a step.
  const {ref}=row.artifacts.find(a=>a.role==='master'), other=complete(sha('beside a draft').slice(0,32));
  Object.assign(other.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const take=(await status(other,c)).rlink.artifacts[0].ref, dry={budget:{generations:0,candidates:0}};
  for (const body of [{activity:'general',seconds:2,refs:[ref]},{activity:'general',seconds:2,refs:[take],referenceRef:ref},
    {actions:[{activity:'walk',seconds:2},{activity:'run',seconds:2}],refs:[ref]}]) {
    const reply=await getBrief({...body,...dry},c);
    assert.deepEqual([reply.ok,reply.stage,reply.reasons,reply.next],[true,'blocked',['draft_unchecked'],undefined],JSON.stringify(reply));
    assert(reply.guidance.some(t=>/kimodo_review.*without draft/.test(t)));
    assert.equal(await shows(reply),true);
  }
  assert.equal(sent.filter(s=>s.name!=='kimodo_status').length,0);
  const patch=await link.inspect({action:'patch',ref,prompt:'Wave.',startFrame:2,endFrame:20},c,config);
  assert.deepEqual([patch.ok,patch.code],[false,'rlink.candidate']); assert.match(patch.error,/draft of poses/);
  // What 3.2 wrote down about it is put right as soon as somebody asks for the job again.
  const store=storeOf(c.workingDir), file=path.join(store,row.run+'.json'), good=JSON.parse(fs.readFileSync(file,'utf8'));
  fs.writeFileSync(file,JSON.stringify({...good,delivery:'targets_unmet',quality_gate:'fail',conflicts:[{kind:'keyframe_targets'}],warnings:[{kind:'effector_targets'}]}));
  const again=await status(value,c);
  assert.deepEqual([again.rlink.delivery,again.quality_gate,again.conflicts],['draft_unchecked','not_evaluated',[]]);
  // One of the three alone is what it was: a check without a result.
  const single=await status(keyed(sha('one open check').slice(0,32),{more:[['body_clearance','not_verified'],['limb_reach','passed']]}),c);
  assert.deepEqual(missed(single.rlink),['clearance_unmet']);
}));

test('an engine without models gets no plan that needs one, and says what it can do',()=>controlled(async(c,sent)=>{
  const tools=client.tools, engine=client.callTool, ask=()=>getBrief({activity:'walk',seconds:2},c);
  const withModel=model=>tools.map(t=>t.name==='kimodo_generate'?{name:t.name,inputSchema:{...t.inputSchema,properties:{...t.inputSchema.properties,model}}}:t);
  client.tools=withModel({enum:['Kimodo-SOMA-RP-v1.2']});
  const plan=await ask();
  assert.equal(plan.next.tool,'kimodo_generate');
  client.tools=withModel({type:'string',description:'None is installed here.'});
  const refused=await ask(), says=reply=>!!reply.guidance?.some(t=>/installed without models.*motion_keyframe/.test(t));
  assert.deepEqual([refused.ok,refused.stage,refused.reasons,refused.next,says(refused)],[true,'stop',['models_missing'],undefined,true],JSON.stringify(refused));
  assert.equal(await shows(refused),true);
  assert.equal((await runner(plan,c)).code,'rlink.models','also when the engine changed after the plan');
  assert.equal(sent.length,0,'no step is used up');
  // What needs no model goes on.
  const take=complete(sha('stock').slice(0,32));
  Object.assign(take.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const {ref}=(await status(take,c)).rlink.artifacts[0];
  assert.equal((await getBrief({activity:'walk',seconds:2,refs:[ref],budget:{generations:0,candidates:0}},c)).next.tool,'motion_audition');
  // Takes that were measured and do not fit stay in the answer, for one take and for a set.
  const miss=async(name,args)=>{
    const out=await engine(name,args);
    if (name==='motion_audition') Object.assign(out.rlink.audition,{status:'failed',eligibleCount:0,recommendedIndex:null}), out.rlink.checks[1].status='failed',
      out.rlink.audition.candidates.forEach(x=>Object.assign(x,{status:'failed',eligible:false,score:20,issueCount:1,checks:{criteria:'failed',biomechanics:'measured'},issues:[{metric:'maxRootAcceleration',action:'review_acceleration',value:5,limit:1,frames:[3,5]}]}));
    return out;
  };
  client.callTool=miss;
  for (const body of [{activity:'walk',seconds:2,refs:[ref],budget:{repairs:0}},{actions:[{activity:'walk',seconds:2},{activity:'run',seconds:2}],refs:[ref]}]) {
    const first=await getBrief({...body,returnNext:true},c);
    let after=first;
    while (after.next) after=await runner(after,c);
    for (const reply of [after,await getBrief({id:first.briefId},c)]) {
      assert.deepEqual([reply.stage,reply.reasons,reply.next,says(reply),reply.budget.used.auditions],['stop',['models_missing'],undefined,true,body.actions?2:1],JSON.stringify(reply));
      assert(reply.audition || reply.shortlist || reply.items,'what was measured is still there');
    }
    assert.equal(await shows(await getBrief({id:first.briefId},c)),true);
  }
  const patch=await link.inspect({action:'patch',ref,prompt:'Wave.',startFrame:2,endFrame:20},c,config);
  assert.deepEqual([patch.ok,patch.code],[false,'rlink.models']);
  // Another way to describe the choice is no sign that there is none.
  for (const model of [{type:'string',default:'Kimodo'},{anyOf:[{const:'Kimodo'}]},{type:'string',description:'Name of a model.'}]) {
    client.tools=withModel(model); assert.equal((await getBrief({activity:'jump',seconds:4},c)).next?.tool,'kimodo_generate',JSON.stringify(model));
  }
  client.tools=withModel({type:'string',description:'None is installed here.'}); client.callTool=engine;
  const about='without models: motion_keyframe, motion_fit, motion_scene, reviews and deliveries. No kimodo_generate';
  client.callTool=async(name,args)=>name==='kimodo_info'?{ok:true,engine:'Ruyi Motion Engine',version:'2.2.0',models:[],installation:about}:engine(name,args);
  client.tools=[...client.tools,{name:'kimodo_info',inputSchema:{type:'object',properties:{}}}];
  const info=await link.call(client,{serverId,toolName:'kimodo_info'},{},c);
  assert.equal(info.installation,about,JSON.stringify(info));
}));

test('the model is told to pin some of the poses, and all of them only where the engine offers nothing else',()=>{
  const brief=app.RuyiMotionBrief.planning(['motion_plan','motion_keyframe']).plan;
  assert.match(brief,/result\.keys\.fewerPins \(result\.keys\.pins if there is none\)/);
  const file=path.join(registry,'kimodo.json'), prior=fs.readFileSync(file), tools=client.tools;
  try {
    fs.writeFileSync(file,JSON.stringify({...JSON.parse(prior),version:'2.0.0'}));
    app.invalidateToolboxCache();
    const catalog=['hyperlink','toolbox_kimodo__motion_plan'].map(name=>({type:'function',function:{name}}));
    const prompt=locale=>app.buildVolatileParts({model:'fixture'},catalog,{},{...config,locale});
    assert.match(prompt('en-US'),/fewerPins \(pins if there is none\)/);
    assert.match(prompt('zh-CN'),/fewerPins（没有就用 pins）/);
  } finally { fs.writeFileSync(file,prior);app.invalidateToolboxCache();client.tools=tools; }
});

test('only a named take may carry a miss or settings unknown here',()=>controlled(async(c,sent,cache)=>{
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='kimodo_status') cache.set(out.id,out);
    return out;
  };
  const add=async(seed,options={},extra={})=>{
    const value=keyed(sha('pool '+seed).slice(0,32),options);
    Object.assign(value.rlink.settings,extra);
    cache.set(value.id,value);
    const {rlink}=await status(value,c);
    assert.equal(rlink.state,'done',seed);
    return [rlink,rlink.artifacts.find(a=>a.role==='master').ref];
  };
  const walk={activity:'walk',seconds:2}, set={actions:[{activity:'walk',seconds:2},{activity:'run',seconds:2}]}, dry={budget:{generations:0,candidates:0}};
  const [short,shortRef]=await add('short',{targets:'failed'}), [later,newer]=await add('newer',{},{laterOption:1});
  // Both carry the tag that is searched first, so they match before any clean take does.
  const search=async query=>(await link.inspect({action:'library',query},c,config)).items.map(m=>m.ref).sort();
  for (const [row,ref] of [[short,shortRef],[later,newer]]) {
    const saved=await link.inspect({track:'library',expectedRevision:0,run:row.run,digest:row.digest,ref,
      catalog:{category:'',tags:['walk'],favorite:false}},c,config,true);
    assert.equal(saved.ok,true,JSON.stringify(saved));
  }
  assert.deepEqual(await search('walk'),[shortRef,newer].sort());
  // The overview replaces the checks, so it must still name the miss.
  const {receipt}=await link.inspect({action:'inspect',run:short.run,query:'motion'},c,config);
  assert.deepEqual([receipt.summaryOnly,receipt.missed],[true,['targets_unmet']]);
  // Nobody asked for either take, so neither is proposed as stock.
  for (const body of [walk,set]) {
    const none=await getBrief({...body,...dry},c);
    assert.equal(none.stage,'stop',JSON.stringify(none));
    assert(!JSON.stringify(none).includes(newer) && !JSON.stringify(none).includes(shortRef));
  }
  for (const extra of [{},{showAll:true}]) {
    const named=await getBrief({activity:'general',seconds:2,refs:[newer],...dry,...extra},c);
    const end=await until(named.briefId,c,undefined,named);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview']]);
    assert(end.guidance.some(t=>/settings this workbench does not know.*not rebuilt here/.test(t)));
  }
  // Named in a set they may be used as well. It says so even when the other clip is still missing.
  for (const [ref,note,...codes] of [[newer,/^The walk clip: made with settings this workbench does not know/],[shortRef,/^The walk clip \(targets_unmet, job /,'targets_unmet']]) {
    const pair=await getBrief({...set,refs:[ref],...dry},c), listed=await until(pair.briefId,c,undefined,pair);
    assert.deepEqual([listed.stage,listed.reasons,listed.items[0].ref],['stop',['insufficient_budget',...codes],ref]);
    assert.equal(listed.guidance.length,1);
    assert.match(listed.guidance[0],note);
    assert.equal((await panel('hyperlink-set-model.js')).checkedSet(listed,{id:pair.briefId}),true);
  }
  // A clean take of the same length is still found without being named, even
  // though it has no tag and the two that cannot be used have the right one.
  const [made,clean]=await add('clean'), {path:file}=made.artifacts.find(a=>a.ref===clean);
  assert.deepEqual(await search('walk'),[shortRef,newer].sort());
  const found=await getBrief({...walk,...dry},c);
  assert.deepEqual([found.stage,found.reasons],['audition',['verify_existing']]);
  assert.deepEqual(found.matches.map(m=>[m.ref,m.discovered]),[[clean,true]]);
  const both=await getBrief({...set,...dry},c);
  assert.deepEqual([both.stage,both.next.arguments.motions],['audition',[file]]);
}));

test('a borrowed pose makes every edit of its source reach the key pose take',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'keys-impact-')));
  const base=complete('e1'.repeat(16),sha('keys base'));
  base.rlink.artifacts[0].fidelity='generated';
  const source=(await status(base,context)).rlink.artifacts[0];
  const ranges=[{source:source.path,sourceStart:0,sourceEnd:20,sourceFps:30,startFrame:0,endExclusive:20}];
  const take=(await status(keyed('e2'.repeat(16),{from:{[source.path]:source.sha256},ranges}),context)).rlink;
  const cut=complete('e3'.repeat(16),sha('keys cut'));
  Object.assign(cut.rlink,{operation:'motion_compose',settings:{unreal:false},sources:[source.path],
    sourceHashes:{[source.path]:source.sha256},timeline:{ranges}});
  cut.rlink.artifacts[0].frames=20;
  const spliced=(await status(cut,context)).rlink;
  const impact=await link.inspect({action:'impact',ref:source.ref,startFrame:40,endFrame:50},context,config);
  assert.deepEqual(impact.reusable,[spliced.run]);
  assert(impact.downstream.includes(take.run));
});

test('planning tools answer at once, take no job slot and leave no receipt',async()=>{
  const context=contextFor(fs.mkdtempSync(path.join(root,'keys-plan-')));
  const {tools,callTool}=client;
  let release, started;
  const held=new Promise(r=>{release=r;}), running=new Promise(r=>{started=r;});
  const use=(toolName,args={})=>link.call(client,{serverId,toolName},args,context);
  const store=storeOf(context.workingDir);
  const files=()=>fs.existsSync(store)?fs.readdirSync(store):[];
  try {
    client.tools=['motion_compose','motion_plan','motion_guide','kimodo_info'].map(name=>({name}));
    client.callTool=async name=>{
      if (name!=='motion_compose') return {readOnly:true,name};
      started();
      await held;
      return {ok:false,error:'stopped'};
    };
    const job=use('motion_compose');
    await running;
    assert.equal((await use('motion_compose')).code,'resource_busy');
    for (const name of ['motion_plan','motion_guide','kimodo_info']) {
      assert.deepEqual(await use(name),{readOnly:true,name});
      assert.equal((await use(name,{rlinkBrief:{}})).code,'rlink.brief');
    }
    assert.deepEqual(files(),[]);
    release();
    await job;
  } finally { release();Object.assign(client,{tools,callTool}); }
});

test('key pose guidance follows the connected engine and leaves an older one unchanged',async()=>{
  const {tools}=client, file=path.join(registry,'kimodo.json'), prior=fs.readFileSync(file);
  const capabilities=async query=>(await link.inspect({action:'capabilities',...(query?{query}:{})},ctx,config)).brief;
  const offered=(...names)=>names.map(name=>({type:'function',function:{name}}));
  const prompt=(locale,...names)=>app.buildVolatileParts({model:'fixture'},offered('hyperlink',...names),{},{...config,locale});
  const robot='robot__motion_plan';
  const suffix=names=>app.buildBridgedCatalog([{id:serverId,_toolbox:'kimodo'}],[{entry:{id:serverId,_toolbox:'kimodo'},
    list:names.map(name=>({name,description:name}))}]).tools.find(t=>/kimodo_generate$/.test(t.function.name)).function;
  try {
    client.tools=['kimodo_generate','motion_audition'].map(name=>({name}));
    for (const query of [undefined,'motion','sequence']) assert.equal((await capabilities(query)).plan,undefined);
    assert.match((await capabilities()).accept,/Do not replace an approved version/);
    client.tools.push({name:'motion_plan'},{name:'motion_guide'});
    assert.match((await capabilities()).plan,/no motion_keyframe.*own phase with a prompt/);
    client.tools.push({name:'motion_keyframe'});
    for (const query of [undefined,'sequence']) {
      const {plan}=await capabilities(query);
      for (const text of ['motion_guide {"example":','walks sideways','rhythm may be too even','result.keys.rhythm']) assert(plan.includes(text),text);
      assert.match(plan,/touches objects, pass the characterScale.*motion_editor_inspect.*to motion_keyframe/);
      assert.match(plan,/Cannot see the preview\? Read result\.keys\.body line by line.*obstacles/);
      assert.match(plan,/in between.*motion_plan.*motion_guide.*table.*method\.use.*motion_keyframe.*result\.keys\.pins/s);
    }
    // Reading existing animation is documented only while the engine offers the import.
    const about=async query=>link.inspect({action:'capabilities',...(query?{query}:{})},ctx,config);
    for (const query of [undefined,'motion']) assert.equal((await about(query)).motionGuide,undefined);
    assert.deepEqual([(await about('assets')).available,(await about('assets')).motionGuide,(await about('summary')).queries.includes('assets')],[false,undefined,false]);
    client.tools.push({name:'motion_asset_import'});
    for (const query of [undefined,'assets']) assert.match((await about(query)).motionGuide,/motion_asset_ue.*motion_asset_inspect.*expectedSources.*tool_open.*exportReadback.*separate authorization/);
    assert.deepEqual([(await about('assets')).brief,(await about('summary')).queries.includes('assets')],[undefined,true]);
    assert.equal((await link.inspect({action:'capabilities',query:'assets'},denied,config)).motionGuide,undefined);
    client.tools.pop();
    // The guide of the engine never appears for a session that cannot use it.
    assert.equal((await link.inspect({action:'capabilities'},denied,config)).brief,undefined);
    assert.doesNotMatch(suffix(['kimodo_generate']).description,/motion_keyframe/);
    assert.match(suffix(['kimodo_generate','motion_keyframe']).description,/pins returned by motion_keyframe/);
    fs.writeFileSync(file,JSON.stringify({...JSON.parse(prior),version:'2.0.0'}));
    app.invalidateToolboxCache();
    for (const locale of ['zh-CN','en-US']) {
      const old=prompt(locale,robot), planned=prompt(locale,'toolbox_kimodo__motion_plan');
      assert.doesNotMatch(old,/motion_plan|motion_guide|motion_keyframe/);
      assert.match(planned,/motion_plan.*motion_guide.*motion_keyframe.*kimodo_generate/s);
      for (const text of ['motion_guide {"example":','walks sideways','rhythm may be too even','result.keys.rhythm']) assert(planned.includes(text),text);
      assert.match(planned,/characterScale.*motion_editor_inspect.*motion_keyframe/s);
      assert.doesNotMatch(planned,/motion_asset/);
      assert.match(prompt(locale,'toolbox_kimodo__motion_asset_inspect'),/query=assets.*motion_asset_inspect.*motion_asset_import.*motion_asset_ue/s);
      for (const text of [old,planned]) assert.match(text,locale==='zh-CN'?/数值通过不等于认可.*不因出了新版就替换/s:
        /Passing numbers are not approval.*do not replace an approved version/s);
    }
  } finally { client.tools=tools;fs.writeFileSync(file,prior);app.invalidateToolboxCache(); }
});

// The panel reads the same planner answer, so check both ends of it.
const panel=name=>import(pathToFileURL(path.resolve(__dirname,'../../ruyi-workbench/app/public/js',name)).href);
async function shows(output) {
  const data=JSON.parse(JSON.stringify(output)), id=data.briefId;
  if (data.items) return (await panel('hyperlink-set-model.js')).checkedSet(data,{id});
  return data.sequence?(await panel('hyperlink-sequence-model.js')).checkedSequence(data,{id}):
    (await panel('hyperlink-set-model.js')).checkedLookup(data,id);
}
const losing=(when,state='failed')=>{
  const engine=client.callTool;
  let n=0;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    return name==='kimodo_review' && when(++n,args)?{ok:true,id:out.id,state,error:'render failed'}:out;
  };
};
const resumed=output=>JSON.parse(output.guidance.find(t=>/new brief/.test(t)).match(/{.*}/)[0]);
const reviewed=sent=>sent.filter(x=>x.name==='kimodo_review').length;

for (const [label,at,state] of [['failed first',1,'failed'],['failed third',3,'failed'],['cancelled second',2,'cancelled']])
  test('a '+label+' preview keeps all versions visible and the others continue in a new brief',()=>controlled(async(c,sent,cache)=>{
    versioned(cache);
    losing(n=>n===at,state);
    const request={phases:windup(),samples:4,showAll:true,returnNext:true};
    const plan=await getBrief(request,c);
    let step=plan;
    for (let n=0;step.next && step.ok && n<12;n++) step=await runner(step,c);
    // The receipt of the lost job already carries every version.
    assert.deepEqual([step.ok,step.state,step.stage,step.next,step.candidate],[false,state,'stop',undefined,undefined]);
    assert.deepEqual(step.reasons,['retry_blocked','preview_failed','versions_unseen']);
    const saved=await getBrief({id:plan.briefId},c);
    assert.equal(await shows(saved),true);
    assert.equal(saved.audition.total,4);
    assert.equal(saved.budget.used.reviews,at);
    for (const {versions} of [step,saved]) {
      assert.deepEqual(versions.map(v=>[v.version,v.full,v.draft,v.previewFailed?.state]),
        [1,2,3,4].map(n=>[n,n<at,true,n===at?state:undefined]));
      assert.deepEqual(versions[at-1].previewFailed,{state,startFrame:0,endFrame:90});
    }
    const recovery=resumed(saved);
    assert.deepEqual(recovery,{refs:saved.versions.filter(v=>v.version!==at).map(v=>v.ref),showAll:true,
      budget:{generations:0,candidates:0,reviews:4-at}});
    assert.deepEqual(resumed(step),recovery);
    const before=reviewed(sent);
    const again=await getBrief({phases:windup(),...recovery},c);
    assert.notEqual(again.briefId,plan.briefId);
    const shown=await until(again.briefId,c,undefined,again);
    assert.deepEqual([shown.stage,shown.reasons],['stop',['hard_failure']]);
    // Same numbers as in the first list, and delivered previews cost nothing.
    assert.deepEqual(shown.versions.map(v=>[v.version,v.full,v.draft]),[1,2,3,4].filter(n=>n!==at).map(n=>[n,true,true]));
    assert.equal(reviewed(sent)-before,4-at);
    assert.equal(sent.filter(x=>x.name==='kimodo_generate').length,1);
    assert.equal(await shows(shown),true);
  }));

test('a version whose preview always fails cannot hide the others or loop',()=>controlled(async(c,sent,cache)=>{
  versioned(cache);
  losing((_,args)=>/\/02\/motion/.test(args.source));
  const plan=await getBrief({phases:windup(),samples:4,showAll:true},c);
  const lost=async id=>{
    let step=await getBrief({id},c);
    for (let n=0;step.next && n<12;n++) {
      await runner(step,c);
      step=await getBrief({id},c);
    }
    return step;
  };
  await runner(plan,c);
  const first=await lost(plan.briefId);
  assert.deepEqual(first.versions.map(v=>!!v.previewFailed),[false,true,false,false]);
  const zero={showAll:true,budget:{generations:0,candidates:0}};
  const same=await getBrief({phases:windup(),refs:first.versions.map(v=>v.ref),...zero},c);
  await runner(same,c);
  const second=await lost(same.briefId);
  assert.deepEqual(second.reasons,['retry_blocked','preview_failed','versions_unseen']);
  assert.deepEqual(second.versions.map(v=>[v.version,v.full]),[[1,true],[2,false],[3,false],[4,false]]);
  const spent=reviewed(sent);
  assert.equal((await getBrief({phases:windup(),refs:first.versions.map(v=>v.ref),...zero},c)).stage,'stop');
  assert.equal(reviewed(sent),spent);
  const rest=await getBrief({phases:windup(),...resumed(second)},c);
  await runner(rest,c);
  const done=await lost(rest.briefId);
  assert.deepEqual(done.reasons,['hard_failure']);
  assert.deepEqual(done.versions.map(v=>[v.version,v.full]),[[1,true],[3,true],[4,true]]);
}));

test('a lost preview never promotes a draft, and a fully shown passing version stays usable',()=>controlled(async(c,sent,cache)=>{
  versioned(cache,(_,file)=>!/\/03\//.test(file));
  losing(n=>n===2);
  const plan=await getBrief({phases:windup(),samples:4,showAll:true,returnNext:true},c);
  const tested=await runner(await runner(plan,c),c);
  assert.deepEqual([tested.eligibility.recommendedVersion,tested.eligibility.recommendedIndex],[3,undefined]);
  const walk=async id=>{
    let step=await getBrief({id},c);
    for (let n=0;step.next && n<12;n++) { await runner(step,c); step=await getBrief({id},c); }
    return step;
  };
  const end=await walk(plan.briefId);
  assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview','preview_failed','versions_unseen']]);
  assert.equal(end.candidate,end.versions[2].ref);
  assert.deepEqual(end.versions.map(v=>[v.draft,v.full]),[[true,false],[true,false],[false,true],[true,false]]);
  assert.equal(await shows(end),true);
  // Without version 1 the same take is the second input of the next audition.
  const next=await getBrief({phases:windup(),...resumed(end),returnNext:true},c);
  const checked=await runner(next,c);
  assert.deepEqual([checked.eligibility.eligible,checked.eligibility.recommendedIndex],[1,undefined]);
  const full=await walk(next.briefId);
  assert.equal(full.candidate,end.candidate);
  assert.deepEqual([full.stage,full.reasons],['ready',['confirmed_preview']]);
  assert.deepEqual(full.versions.map(v=>[v.version,v.draft]),[[2,true],[3,false],[4,true]]);
  // The passing version itself has no preview here, so nothing is ready.
  losing((_,args)=>/\/03\/motion/.test(args.source));
  const other=await getBrief({phases:windup(),samples:4,seed:9,showAll:true},c);
  await runner(other,c);
  const none=await walk(other.briefId);
  assert.deepEqual([none.stage,none.reasons],['stop',['retry_blocked','preview_failed','versions_unseen']]);
  assert.equal(none.candidate,none.versions[2].ref);
  assert.equal(none.versions[2].previewFailed.state,'failed');
  // Three reviews are left for four versions. The take that can be used comes first.
  const retry=none.guidance.find(t=>t.includes('retried once, alone'));
  assert.deepEqual(JSON.parse(retry.match(/{.*}/)[0]),{refs:[none.candidate],showAll:true,budget:{generations:0,candidates:0,reviews:1}});
  assert.deepEqual(resumed(none),{refs:[1,2,4].map(n=>none.versions[n-1].ref),showAll:true,budget:{generations:0,candidates:0,reviews:2}});
}));

test('recovery advice stays inside the reviews the user allowed, and a passing take is retried only once',()=>controlled(async(c,sent,cache)=>{
  versioned(cache,(_,file)=>!/\/02\//.test(file));
  let lost=()=>true;
  losing((n,args)=>lost(args));
  const walk=async brief=>{
    let step=await getBrief({phases:windup(),...brief},c);
    for (let n=0;step.next && n<12;n++) { await runner(step,c); step=await getBrief({id:step.briefId},c); }
    return step;
  };
  const line=(step,text)=>step.guidance.find(t=>t.includes(text));
  // The lost preview spent the only review, so there is nothing to copy.
  const one=await walk({samples:4,showAll:true,budget:{reviews:1}});
  assert.match(line(one,'Seeing the other'),/takes 3 reviews with refs \[.*this budget has none left\. Ask the user first/);
  assert(!one.guidance.some(t=>/"reviews":/.test(t)));
  let before=reviewed(sent);
  lost=args=>/\/01\//.test(args.source);
  const two=await walk({samples:4,showAll:true,seed:5,budget:{reviews:3}});
  assert.deepEqual(resumed(two).budget,{generations:0,candidates:0,reviews:1});
  assert.match(line(two,'new brief'),/takes 2 reviews and this budget has 1 left for it\. Ask the user/);
  const rest=await walk(resumed(two));
  assert.deepEqual([rest.stage,reviewed(sent)-before],['ready',3]);
  // The only passing version loses its preview, then loses it again.
  lost=args=>/\/02\//.test(args.source);
  const gone=await walk({samples:4,showAll:true,seed:6});
  const retry=JSON.parse(line(gone,'retried once, alone').match(/{.*}/)[0]);
  assert.deepEqual([gone.stage,retry.refs],['stop',[gone.candidate]]);
  const again=await walk(retry);
  assert(line(again,'already previewed alone') && !line(again,'retried once'));
  before=reviewed(sent);
  assert.equal((await walk(retry)).stage,'stop');
  assert.equal(reviewed(sent),before);
  lost=()=>false;
  const fine=await walk({...retry,budget:{...retry.budget,auditions:2}});
  assert.deepEqual([fine.stage,fine.candidate],['ready',gone.candidate]);
  for (const step of [one,two,rest,gone,again,fine]) assert.equal(await shows(step),true);
}));

test('stopping while a preview receipt is being written leaves a list the panel still shows',()=>controlled(async(c,sent,cache)=>{
  versioned(cache);
  const plan=await getBrief({phases:windup(),samples:3,showAll:true},c);
  let step=plan;
  while (step.next && step.stage!=='compare') {
    await runner(step,c);
    step=await getBrief({id:plan.briefId},c);
  }
  const stop=new AbortController(), rename=fs.promises.rename;
  fs.promises.rename=async(from,to)=>{
    await rename.call(fs.promises,from,to);
    if (/[a-f0-9]{32}\.json$/.test(to) && JSON.parse(fs.readFileSync(to,'utf8')).state==='submitting') stop.abort();
  };
  try { await assert.rejects(runner(step,{...c,signal:stop.signal}),{name:'AbortError'}); }
  finally { fs.promises.rename=rename; }
  const saved=await getBrief({id:plan.briefId},c);
  assert.equal(reviewed(sent),0);
  assert.deepEqual([saved.stage,saved.versions.map(v=>v.previewFailed?.state)],['stop',['not_submitted',undefined,undefined]]);
  assert.equal(await shows(saved),true);
}));

test('an action set and the next receipt name a clip that missed its own target',()=>controlled(async(c,sent,cache)=>{
  const refs=[];
  for (const targets of ['failed','passed']) {
    const value=keyed(sha('set '+targets).slice(0,32),{targets});
    value.rlink.operation='motion_compose';
    refs.push((await status(value,c)).rlink.artifacts.find(a=>a.role==='master').ref);
  }
  const plan=await getBrief({actions:pair(),refs,returnNext:true},c);
  let step=plan;
  for (let n=0;step.next && n<4;n++) step=await runner(step,c);
  assert.deepEqual([step.stage,step.reasons],['shortlist',['review_required','targets_unmet']]);
  const flawed=step.items.find(i=>i.delivery);
  assert.deepEqual([flawed.ref,flawed.delivery],[refs[0],'targets_unmet']);
  assert(step.guidance[0].startsWith('The '+flawed.activity+' clip (targets_unmet, job '));
  const {checkedSet}=await panel('hyperlink-set-model.js'), id={id:plan.briefId};
  const listed=JSON.parse(JSON.stringify(await getBrief(id,c)));
  assert.equal(checkedSet(listed,id),true);
  listed.items.find(i=>i.delivery).delivery='made_up';
  assert.equal(checkedSet(listed,id),false);
}));

test('a set that ends with a failed job still says what the named clip missed',()=>controlled(async(c,sent,cache)=>{
  const value=keyed(sha('set blocked').slice(0,32),{targets:'failed',more:[['limb_reach','failed']]});
  const ref=(await status(value,c)).rlink.artifacts.find(a=>a.role==='master').ref;
  const {checkedSet}=await panel('hyperlink-set-model.js'), engine=client.callTool;
  const miss=' (targets_unmet, reach_unmet, job '+value.id+')';
  // First the generation of the missing clip fails, then already the second check of the stock.
  for (const [tool,style,label,delivery] of [['kimodo_generate','neutral','The walk clip','targets_unmet'],
    ['motion_audition','restrained','Named clip 1',undefined]]) {
    client.callTool=async(name,args)=>{
      if (name!==tool || name==='motion_audition' && args.intent!=='run') return engine(name,args);
      const id=sha(schema+'/motion/'+args.idempotencyKey).slice(0,32);
      return {ok:true,id,state:'failed',code:'motion.failed'};
    };
    const plan=await getBrief({actions:pair().map(a=>({...a,style})),refs:[ref],returnNext:true},c);
    let step=plan;
    for (let n=0;step.next && n<4;n++) step=await runner(step,c);
    const id={id:plan.briefId}, end=await getBrief(id,c);
    assert.deepEqual([end.stage,end.reasons],['stop',['retry_blocked','targets_unmet','reach_unmet']],tool);
    assert.equal(end.items[0].delivery,delivery);
    assert.equal(end.guidance.length,1);
    assert(end.guidance[0].startsWith(label+miss),end.guidance[0]);
    assert.equal(checkedSet(JSON.parse(JSON.stringify(end)),id),true);
    // The receipt of the failed job says it too. It stays a failure with nothing to submit.
    assert.deepEqual([step.ok,step.state,step.next,step.reasons,step.guidance],[false,'failed',undefined,end.reasons,end.guidance]);
  }
}));

test('a revised take names what its source missed until the same request is met',()=>controlled(async(c,sent,cache)=>{
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='kimodo_status') cache.set(out.id,out);
    return out;
  };
  const keep=async value=>{
    cache.set(value.id,value);
    const {rlink}=await status(value,c);
    assert.equal(rlink.state,'done',JSON.stringify(rlink));
    return rlink.artifacts.find(a=>a.role==='master');
  };
  const edit=(name,source,{start=0,frames=60,settings={unreal:false},...rest}={})=>{
    const value=complete(sha('revised '+name).slice(0,32),sha('revised bytes '+name));
    Object.assign(value.rlink.artifacts[0],{fidelity:'native_skeleton',skeleton:'somaskel77',frames});
    Object.assign(value.rlink,{operation:'motion_compose',settings,sources:[source.path],sourceHashes:{[source.path]:source.sha256},
      timeline:{ranges:[{source:source.path,sourceStart:start,sourceEnd:start+frames,sourceFps:30,startFrame:0,endExclusive:frames}]}},rest);
    return value;
  };
  const check=async(ref,extra={},base={activity:'general',seconds:2})=>{
    const first=await getBrief({...base,refs:[ref],budget:{generations:0,candidates:0},...extra},c);
    return until(first.briefId,c,undefined,first);
  };
  const note=(end,label,job)=>end.guidance.some(t=>t.includes(label+' (targets_unmet, job '+job+')'));
  const bad=keyed(sha('revised source').slice(0,32),{targets:'failed'}), source=await keep(bad);

  // A whole-take edit, a replaced stretch, and an edit of that edit.
  const whole=await keep(edit('whole',source));
  const patch=edit('patch',source,{operation:'kimodo_generate',
    replaceRange:{source:source.path,startFrame:20,endFrame:50,generatedFrames:30,preservedFrames:30}});
  delete patch.rlink.timeline;
  delete patch.rlink.settings;
  patch.rlink.checks.push({name:'outside_unchanged',status:'passed'});
  const patched=await keep(patch), again=await keep(edit('again',patched));
  for (const take of [whole,patched,again]) {
    const end=await check(take.ref);
    assert.deepEqual([end.stage,end.candidate,end.reasons],['ready',take.ref,['confirmed_preview','targets_unmet']]);
    assert(note(end,'The source of the selected take',bad.id),JSON.stringify(end.guidance));
    const all=await check(take.ref,{showAll:true});
    assert.deepEqual([all.stage,all.reasons,all.versions[0].delivery],['ready',['confirmed_preview','targets_unmet'],'targets_unmet']);
    assert(note(all,'The source of version 1',bad.id));
    assert.equal(await shows(all),true);
  }
  // A set says it as well, and nobody is offered such a take without asking for it.
  const pairOf={actions:pair()};
  const listed=await check(again.ref,{},pairOf);
  assert.deepEqual([listed.stage,listed.reasons,listed.items[0].delivery],['stop',['insufficient_budget','targets_unmet'],'targets_unmet']);
  assert(note(listed,'The source of the walk clip',bad.id));
  for (const body of [{activity:'walk',seconds:2},pairOf])
    assert.equal((await getBrief({...body,budget:{generations:0,candidates:0}},c)).stage,'stop');

  // A cut may have left the missed frame out, and a clean source has nothing to say.
  const long=await keep(keyed(sha('revised long').slice(0,32),{targets:'failed',frames:90}));
  const clean=await keep(keyed(sha('revised clean').slice(0,32)));
  for (const take of [await keep(edit('cut',long,{start:30})),await keep(edit('tidy',clean))]) {
    const end=await check(take.ref);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview']]);
    assert(!end.guidance.some(t=>t.includes('_unmet')));
  }

  // A failed body space check is settled only by an edit that passed the same request.
  const space=[{joint:'body',mode:'avoid',boxMin:[5,0,5],boxMax:[6,1,6],radiusMetres:.06}], other=[{...space[0],boxMax:[6,2,6]}];
  const report=(asked,hit)=>({schema:'ruyi.motion.space.v1',unit:'m',up:'Y',interpolation:'linear_joint_positions',
    status:hit?'failed':'passed',failedCount:hit?1:0,unknownCount:0,maxPenetrationMetres:hit?.2:0,maxReachErrorMetres:null,
    constraints:[{...asked[0],index:1,startFrame:0,endFrame:60,toleranceMetres:0,status:hit?'failed':'passed',measuredFrames:60,
      missingFrames:0,violatedFrames:hit?3:0,violatedIntervals:hit?3:0,unresolvedIntervals:0,peakFrame:hit?10:0,peakFraction:0,
      peakSegment:[5,6],maxPenetrationMetres:hit?.2:0,maxReachErrorMetres:null}]});
  const spaced=(name,from,asked,hit)=>{
    const value=edit(name,from,{settings:{unreal:false,space:asked}});
    value.rlink.artifacts[0].space=report(asked,hit);
    value.rlink.checks.push({name:'space_constraints',status:hit?'failed':'passed'});
    return value;
  };
  const blocked=spaced('blocked',clean,space,true), inBox=await keep(blocked);
  for (const [name,asked,codes] of [['same',space,[]],['other',other,['space_unmet']]]) {
    const end=await check((await keep(spaced(name,inBox,asked,false))).ref);
    assert.deepEqual([end.stage,end.reasons],['ready',['confirmed_preview',...codes]],name);
    assert.equal(end.guidance.some(t=>t.includes('The source of the selected take (space_unmet, job '+blocked.id+')')),codes.length>0);
  }

  // An edit made inside the brief itself: the named take has bad timing and is revised once.
  client.tools.find(t=>t.name==='motion_compose').inputSchema.properties.timeMap={};
  const submit=client.callTool;
  client.callTool=async(name,args)=>{
    if (name!=='motion_compose') return submit(name,args);
    const {timeMap,groundMetres,expectedFrames,blender,unreal}=args, value=edit('timing',source,
      {settings:{timeMap,groundMetres,expectedFrames,blender,unreal}});
    value.id=sha(schema+'/motion/'+args.idempotencyKey).slice(0,32);
    value.files=[value.rlink.artifacts[0].path='jobs/'+value.id+'/01/motion.npz'];
    Object.assign(value.rlink.artifacts[0],{sourceSha256:source.sha256,timeMap:timeReport(timeMap,false)});
    value.rlink.checks.push({name:'outside_unchanged',status:'passed'},{name:'time_map_guard',status:'passed'});
    cache.set(value.id,value);
    return value;
  };
  const timed=await check(source.ref,{timeMap:timeCurve(),groundMetres:0,budget:{reviews:1}},{seconds:2});
  assert.deepEqual([timed.stage,timed.reasons,timed.timeMap.sourceRef],['ready',['confirmed_preview','targets_unmet'],source.ref],JSON.stringify(timed));
  assert(note(timed,'The source of the selected take',bad.id));
}));

test('craft notes beside space or joint checks never fail a receipt, reach the ledger or a rebuild',async()=>{
  // Evidence copied from engine receipts of one edit, shortened to the checked fields.
  const space=[{joint:'body',mode:'avoid',boxMin:[5,0,5],boxMax:[6,1,6],radiusMetres:.06}];
  const limits=[{metric:'leftKneeFlexion',kind:'hard',maxDegrees:175}];
  const cases={
    space:[space,{schema:'ruyi.motion.space.v1',unit:'m',up:'Y',interpolation:'linear_joint_positions',status:'passed',
      failedCount:0,unknownCount:0,maxPenetrationMetres:0,maxReachErrorMetres:null,constraints:[{...space[0],index:1,startFrame:0,
        endFrame:40,toleranceMetres:0,status:'passed',measuredFrames:40,missingFrames:0,violatedFrames:0,violatedIntervals:0,
        unresolvedIntervals:0,peakFrame:0,peakFraction:0,peakSegment:[5,6],maxPenetrationMetres:0,maxReachErrorMetres:null}]},'space_constraints'],
    biomechanics:[{activity:'general',limits},{schema:'ruyi.motion.biomechanics.v1',activity:'general',style:'neutral',status:'passed',
      eligible:true,score:97.5797,hardFailures:0,unknownCount:0,softWarnings:0,highlights:[],sourceStart:0,sourceEnd:40,
      support:{source:'fk_velocity_height',status:'estimated',leftFraction:.375,rightFraction:.075,doubleFraction:.125,
        airFraction:.425,transitions:5}},'biomechanics_limits']};
  const craft={types:['everyday','burst'],cueFrame:10,approved:'inbox/PRIVATE.npz'};
  const {context,read,submit,base,a,patch,compose}=recoveryFixture();
  const origin=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  for (const [key,[asked,report,check]] of Object.entries(cases)) {
    const make=(id,notes)=>{
      const cut=compose(id.repeat(16),[[a,0,40]],{unreal:false,[key]:asked,craft:notes});
      cut.rlink.artifacts[0][key]=report;
      cut.rlink.checks.push({name:check,status:'passed'},{name:'craft_review',status:'not_verified'});
      return cut;
    };
    const {rlink}=await submit(make(key==='space'?'d1':'d2',craft));
    assert.deepEqual([rlink.state,rlink.delivery,rlink.settings],['done','engine_output',{unreal:false,[key]:asked}],key);
    for (const [i,bad] of [true,{types:'burst'},{types:[]}].entries()) {
      const told=(await status(make('d3',bad),contextFor(fs.mkdtempSync(path.join(root,'craft-'+key+i))))).rlink;
      assert.deepEqual([told.state,told.differs,told.settings.incomplete],['done',['report'],true],key+JSON.stringify(bad));
    }
  }
  const plan=await read({action:'rebuild',ref:origin.artifacts[0].ref,replacement:replacement.artifacts[0].ref});
  const replays=plan.tasks.filter(t=>t.tool==='motion_compose');
  assert(replays.length===2 && replays.every(t=>!('craft' in t.arguments)),JSON.stringify(plan));
  const store=storeOf(context.workingDir);
  assert(!fs.readdirSync(store).some(f=>/"craft"|cueFrame|PRIVATE/.test(fs.readFileSync(path.join(store,f),'utf8'))));
});

test('an edit without settings keeps its misses, malformed and newer settings are never reused',async()=>{
  const {read,submit,base,a,patch,compose}=recoveryFixture();
  const origin=(await submit(base)).rlink, replacement=(await submit(patch)).rlink;
  const make=(id,settings,...checks)=>{
    const cut=compose(id.repeat(16),[[a,0,20]],settings);
    if (settings===undefined) delete cut.rlink.settings;
    cut.rlink.checks.push(...checks.map(name=>({name,status:'failed'})));
    return cut;
  };
  const malformed=[];
  for (const [i,bad] of [null,'bogus',[],true,0,{unreal:'yes'},{groundMetres:'0'},{craft:true},{craft:{types:'burst'}},{craft:{types:[]}}].entries()) {
    const told=(await submit(make('b'+i,bad))).rlink;
    assert.deepEqual([told.state,told.differs,app.RuyiMotionEvidence.unprompted(told)],['done',['report'],false],JSON.stringify(bad));
    malformed.push(told.run);
  }
  const clean=(await submit(make('d4'))).rlink, missed=(await submit(make('d5',undefined,'effector_targets'))).rlink;
  assert.deepEqual([clean.delivery,missed.state,missed.delivery],['engine_output','done','targets_unmet']);
  const newer=(await submit(make('d6',{unreal:false,laterOption:1}))).rlink;
  assert.deepEqual([newer.state,newer.delivery,newer.settings],['done','engine_output',{unreal:false,incomplete:true}]);
  const plan=await read({action:'rebuild',ref:origin.artifacts[0].ref,replacement:replacement.artifacts[0].ref});
  assert.deepEqual(plan.reused,[clean.run]);
  assert.deepEqual(plan.tasks.filter(t=>t.reason==='delivery_unavailable' && t.state==='done').map(t=>t.run).sort(),[missed.run,newer.run,...malformed].sort());
  // A later host may understand what an older one recorded as incomplete.
  const known=(await submit(make('d6',{unreal:false,craft:{types:['everyday']}}))).rlink;
  assert.deepEqual([known.state,known.run,known.artifacts.length],['done',newer.run,1]);
  assert.deepEqual(known.settings,{unreal:false});
});

test('an incomplete record is completed only when every setting both readings know agrees',async()=>{
  const {submit,a,compose}=recoveryFixture();
  const first={unreal:false,groundMetres:0,laterOption:1};
  const cases=[
    ['e1',{unreal:false,groundMetres:0},'done',{unreal:false,groundMetres:0}],
    ['e2',{groundMetres:0,unreal:false,blender:false},'done',{unreal:false,groundMetres:0,blender:false}],
    // Still not everything is understood, so the first record stays.
    ['e3',{unreal:false,blender:false,groundMetres:0,laterOption:1},'done',{unreal:false,groundMetres:0,incomplete:true}],
    ['e4',{unreal:false,laterOption:1,otherOption:1},'done',{unreal:false,groundMetres:0,incomplete:true}],
    ['e5',{unreal:true,groundMetres:0},'warned'],
    ['e6',{unreal:false,groundMetres:.01},'warned'],
    // What a later report no longer says is no contradiction: it may go without saying.
    ['e7',{unreal:false},'done',{unreal:false,groundMetres:0}],
    ['e8',undefined,'done',{unreal:false,groundMetres:0,incomplete:true}],
    ['e9',{unreal:true,groundMetres:0,laterOption:1},'warned']
  ];
  for (const [id,next,state,settings] of cases) {
    const report=value=>{
      const cut=compose(id.repeat(16),[[a,0,20]],value);
      if (value===undefined) delete cut.rlink.settings;
      return cut;
    };
    const old=(await submit(report(first))).rlink;
    assert.deepEqual([old.state,old.settings],['done',{unreal:false,groundMetres:0,incomplete:true}]);
    const now=(await submit(report(next))).rlink;
    // The files are the same, so the job stays. Two accounts that contradict each other are never settled by asking again.
    assert.deepEqual([now.state,now.digest,now.artifacts],['done',old.digest,old.artifacts],id);
    if (state==='done') assert.deepEqual([now.settings,now.differs],[settings,undefined],id);
    else for (const next of [now,(await submit(report(first))).rlink,(await submit(report({unreal:false,groundMetres:0}))).rlink]) {
      // In e9 the account that contradicts was not understood itself. A clear one that agrees with the record settles it.
      const settled=id==='e9' && next.differs===undefined;
      assert.deepEqual([next.settings,next.warnings.some(w=>w.kind==='assessment_differs'),next.quality_gate],
        [settled?{unreal:false,groundMetres:0}:old.settings,!settled,'not_evaluated'],id);
      assert.equal(settled,id==='e9' && next.settings.incomplete===undefined);
    }
  }
});

test('showAll gives the action conflict of each version and keeps the weak evidence warning',()=>controlled(async(c,sent,cache)=>{
  delivering(cache);
  const engine=client.callTool;
  let cues;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name==='motion_audition') out.rlink.audition.candidates.forEach((row,i)=>Object.assign(row.intent,cues[i]));
    return out;
  };
  const conflict=motionCue('walk','conflict'), weak={...motionCue('walk','weak'),score:40,reasons:['weak_cues']};
  const show=async(list,extra)=>{
    cues=list;
    const plan=await getBrief({activity:'walk',seconds:2,samples:list.length,showAll:true,returnNext:true,...extra},c);
    let step=plan;
    for (let n=0;step.next && n<12;n++) step=await runner(step,c);
    const saved=await getBrief({id:plan.briefId},c);
    assert.equal(await shows(saved),true);
    assert.deepEqual(step.versions,saved.versions.map(({sha256,...v})=>v));
    return step;
  };
  // Past the shortlist of three, the version row is the only place left.
  const mixed=await show([{},{},{},conflict]);
  assert.equal(mixed.stage,'ready');
  assert.deepEqual(mixed.versions.map(v=>[v.status,v.draft,v.intent]),[...Array(3).fill(['passed',false,undefined]),
    ['passed',true,{status:'conflict',reasons:['still_moving']}]]);
  assert(!mixed.guidance.some(t=>/evidence is weak/.test(t)));
  const soft=await show([weak,weak],{steps:30});
  assert.deepEqual(soft.versions.map(v=>[v.draft,v.intent]),Array(2).fill([false,{status:'weak',reasons:['weak_cues']}]));
  assert(soft.guidance.some(t=>/evidence is weak or missing/.test(t)));
  assert.match(soft.guidance.at(-1),/Let the user choose/);
}));

test('showAll separates an unfinished choice from unseen versions, counts real lengths and completes a passing take first',()=>controlled(async(c,sent,cache)=>{
  versioned(cache,index=>index!==2);
  const run=async request=>{
    const plan=await getBrief({...request,showAll:true},c);
    return [plan,await until(plan.briefId,c,undefined,plan)];
  };
  const [,many]=await run({phases:windup(),samples:6});
  assert.deepEqual([many.stage,many.reasons],['ready',['confirmed_preview','versions_unseen','insufficient_budget']]);
  assert.deepEqual(many.versions.map(v=>v.full),[true,true,true,true,false,false]);
  // Four first windows spend the whole budget before the passing take ends.
  const [,wide]=await run({phases:windup(3),samples:4});
  assert.deepEqual([wide.stage,wide.reasons],['stop',['preview_incomplete','versions_unseen','insufficient_budget']]);
  assert.deepEqual([wide.coverage.reviewedFrames,wide.coverage.frames],[240,270]);
  const [plan,long]=await run({phases:windup(7),samples:2});
  assert(plan.guidance.some(t=>/needs 6 reviews, this budget has 4/.test(t)));
  assert.deepEqual(long.versions.map(v=>v.previews.length),[1,3]);
  assert.deepEqual([long.stage,long.reasons],['ready',['confirmed_preview','versions_unseen','insufficient_budget']]);
  for (const answer of [many,wide,long]) assert.equal(await shows(answer),true);
  // The brief says two seconds, the takes have twenty-one.
  const short=await getBrief({activity:'general',refs:long.versions.map(v=>v.ref),showAll:true,
    budget:{generations:0,candidates:0}},c);
  assert(short.guidance.some(t=>/needs 6 reviews, this budget has 2/.test(t)),JSON.stringify(short));
  const text=app.RuyiMotionBrief.capabilities.versions;
  assert.match(text,/seconds or phases that match the length of the takes/);
  assert.match(text,/Long takes can use them up/);
  assert.match(app.RuyiMotionSequence.capabilities.prompt,/next\.arguments\.segments\[\]\.text, or send the full brief again/);
  assert.match(app.RuyiMotionSequence.capabilities.versions,/at most 4 reviews/);
}));

test('gestures carry only scoped evidence, including explicit missing orientation and hand side',()=>{
  const g={kind:'look-up',hand:null,status:'weak',reason:'partial_cues',metrics:{peakFrame:42,holdFrames:0,peakPitchDegrees:8}};
  const check=(g,missing=false)=>app.RuyiMotionPhases.validGesture(g,30,60,missing);
  assert.equal(check(g),true);
  for (const bad of [{hand:'right'},{reason:'head_pitch'},{metrics:{...g.metrics,peakFrame:60}},
    {metrics:{...g.metrics,peakPitchDegrees:91}},{kind:'other'}]) assert.equal(check({...g,...bad}),false);
  const hand={kind:'wave',hand:'left',reason:'lateral_reversals',status:'supported',
    metrics:{peakFrame:44,holdFrames:12,maxHeight:.1,maxForward:.3,maxReach:.91,lateralSpan:.4,heightDrop:-.2,reversals:3,handUp:null}};
  assert.equal(check(hand),true);
  assert.equal(check({...hand,metrics:{...hand.metrics,handUp:1.1}}),false);
  assert.equal(check({...hand,metrics:{...hand.metrics,privateText:'redacted'}}),false);
  const missing={...g,status:'inconclusive',reason:'window_outside_motion',metrics:{}};
  assert.equal(check(missing,true),true);
  assert.equal(check(missing,false),false);
  assert.equal(app.RuyiMotionPhases.cueStatus({phaseIntentStatus:'conflict',phaseGestureStatus:'supported'}),'conflict');
});

const pair=()=>[{activity:'walk',seconds:2},{activity:'run',seconds:2}];
test('video orientation distinguishes missing, ambiguous and guided evidence and cannot carry untrusted report details',async()=>{
  const facing={requested:'auto',status:'ambiguous',initialFacing:'front',reviewRequired:false,
    correctionFrames:34,unreliableFrames:8,projectionCrossings:0};
  const check=app.RuyiMotionEvidence.facing;
  const unknown={status:'unavailable',reviewRequired:true};
  assert.deepEqual(check(undefined,59,0),unknown);
  for (const patch of [{status:'ok'},{status:'guided'},{status:'side_view'},{unreliableFrames:-1},
      {correctionFrames:33},{projectionCrossings:59},{requested:'unspecified'},{initialFacing:'left'}])
    assert.deepEqual(check({...facing,...patch},59,34),unknown);
  assert.equal(check({...facing,requested:'front',status:'guided'},59,34).reviewRequired,false);
  assert.equal(check({...facing,status:'estimated',projectionCrossings:1},59,34).reviewRequired,true);
  assert.equal(check({...facing,status:'estimated',unreliableFrames:13},59,34).reviewRequired,true);
  const context=contextFor(fs.mkdtempSync(path.join(root,'video-facing-')));
  const id=sha('video').slice(0,32), file='motions/'+id+'/review.mp4', hash=sha('video-bytes');
  const payload={ok:true,id,state:'done',files:[file],result:{source:'video',sideCorrections:34,
    sourceSha256:hash,frameCount:59,fps:30,facingEvidence:{...facing,message:'fixture-private-detail'}},
    rlink:{schema,operation:'kimodo_review',profile:'motion',sources:['inbox/fixture-private-detail.mp4'],
      sourceHashes:{'inbox/fixture-private-detail.mp4':hash},checks:[{name:'artifact_integrity',status:'passed'}],
      artifacts:[{role:'preview',type:'video',bytes:18000,sha256:sha(file),path:file,frames:59,fps:30,sourceSha256:hash}]}};
  const result=await status(payload,context);
  assert.equal(result.ok,true);
  const evidence={...facing,reviewRequired:true};
  assert.deepEqual(result.rlink.facingEvidence,evidence);
  const read=await link.inspect({action:'inspect',run:result.rlink.run,query:'motion'},context,config);
  assert.equal(read.receipt.proxy,true);
  assert.deepEqual(read.receipt.facingEvidence,evidence);
  assert(!JSON.stringify(read).includes('fixture-private-detail'));
  assert(!JSON.stringify(result.rlink).includes('fixture-private-detail'));
  const other=contextFor(fs.mkdtempSync(path.join(root,'video-mismatch-')));
  payload.result.sourceSha256=sha('changed');
  assert.deepEqual((await status(payload,other)).rlink.facingEvidence,unknown);
});
test('the direct reference worker keeps only numeric orientation hints and labels unknown measurements',async()=>{
  const dir=path.join(registry,'motion-reference.json');
  fs.writeFileSync(dir,JSON.stringify({schema:1,id:'motion-reference',kind:'worker',version:'0.2.0',protocol:'ruyi.motion.v1',
    run:{cwd:root,command:process.execPath,args:['--version']}}));
  try {
    app.invalidateToolboxCache();
    const f={'review.mp4':Buffer.from('synthetic'), 'motion.json':Buffer.from('{}')};
    const r=await link.reference(f,{source:'video',sideCorrections:0,frameCount:12,fps:30},ctx,config);
    assert(r.run);
    const read=await link.inspect({action:'inspect',run:r.run,query:'motion'},ctx,config);
    assert.deepEqual(read.receipt.facingEvidence,{status:'unavailable',reviewRequired:true});
    assert.equal(read.receipt.proxy,true);
    const b=await link.reference(f,{source:'kimodo',sideCorrections:0,frameCount:12,fps:30},ctx,config);
    assert(!b.facingEvidence);
  } finally { fs.unlinkSync(dir);app.invalidateToolboxCache(); }
});
async function inventory(c,seed) {
  const job=complete(sha(seed).slice(0,32),sha(seed+'-clip'));
  Object.assign(job.rlink.artifacts[0],{skeleton:'somaskel77',fidelity:'generated',candidate:1});
  return (await status(job,c)).rlink.artifacts[0].ref;
}
test('independent sets reject incompatible claims and strictly reserve total frame-steps and enough auditions',()=>controlled(async(c,sent)=>{
  const caps=await link.inspect({action:'capabilities',query:'actions'},c,c.config);
  assert.equal(caps.ok,true);
  const demo=await getBrief(caps.brief.example.brief,c);
  assert.equal(demo.stage,'generate');
  assert.equal(demo.estimate.frameSteps,7560);
  assert.equal(demo.next.independent,5);
  const actions=pair();
  for (const brief of [{actions:[]},{actions:[actions[0],actions[0]]},{actions,extras:true},{actions,refs:[1]},
      {actions,budget:{auditions:15}},{actions,budget:{reviews:1}},{actions,budget:0},{actions,steps:0},
      {actions:[actions[0],{activity:'general',seconds:2}]},
      {actions:[{...actions[0],criteria:{framesMax:1}},actions[1]]},
      {actions:[actions[0],{...actions[1],rootPath:[]}]}])
    assert.equal((await getBrief(brief,c)).code,'rlink.brief',JSON.stringify(brief));
  assert.equal((await getBrief({actions},c,'merge these')).code,'rlink.brief');
  for (const budget of [{auditions:1},{generations:0},{frameSteps:2879},{candidates:1}]) {
    const p=await getBrief({actions,budget},c);
    assert.equal(p.stage,'stop');
    assert.equal(p.next,undefined);
    assert.deepEqual(p.reasons,['insufficient_budget']);
  }
  const conflict=await getBrief({actions:[{...actions[0],criteria:{displacementMinMetres:6,speedMax:1}},actions[1]]},c);
  assert.equal(conflict.stage,'blocked');
  assert.equal(conflict.blockers[0].activity,'walk');
  assert.equal(sent.length,0);
}));
test('an independent set bills one load and two samples, resumes by identity, and never selects, previews or imports',()=>controlled(async(c,sent)=>{
  const brief={actions:pair(),returnNext:true,device:'cpu',budget:{frameSteps:2880,auditions:2}};
  const plan=await getBrief(brief,c), id=plan.briefId;
  const segments=plan.next.arguments.segments;
  assert.equal(plan.next.independent,2);
  for (const extras of [{segments:[...segments].reverse()},{promptBatch:{maxSeconds:3600}},{device:'cuda'},{samples:2}])
    assert.equal((await runner(plan,c,extras)).code,'rlink.brief');
  assert.equal(sent.length,0);
  // The brief names its model and seed next to the arguments. Sending them along is no change.
  assert(plan.next.model && Number.isInteger(plan.next.seed));
  const first=await runner(plan,c,{rlinkWait:0,model:plan.next.model,seed:plan.next.seed});
  assert.equal(first.pending,true,JSON.stringify(first));
  assert.equal(sent[0].args.promptBatch.maxSeconds,900);
  assert.equal(sent[0].args.device,'cpu');
  assert.equal(sent[0].args.samples,1);
  assert.equal((await runner(plan,c)).code,'rlink.brief');
  const resumed=await getBrief({id,returnNext:true},c);
  assert.equal(resumed.stage,'resume');
  const checked=await runner(resumed,c);
  assert.equal(checked.stage,'audition');
  assert.equal(checked.checking,'walk');
  assert.match(checked.next.arguments.motions[0],/\/01\/motion\.npz$/);
  const second=await runner(checked,c);
  assert.equal(second.checking,'run');
  assert.match(second.next.arguments.motions[0],/\/02\/motion\.npz$/);
  const done=await runner(second,c);
  assert.equal(done.stage,'shortlist');
  assert.equal(done.reviewRequired,true);
  assert.equal(done.next,undefined);
  assert.equal(new Set(done.items.map(i=>i.ref)).size,2);
  assert.deepEqual(done.items,(await getBrief(brief,c)).items);
  assert.deepEqual(done.budget.used,{generations:1,candidates:2,repairs:0,reviews:0,auditions:2,frameSteps:2880});
  assert.deepEqual(sent.map(x=>x.name),['kimodo_generate','kimodo_status','motion_audition','motion_audition']);
}));
test('global matching gives the scarce source to its only suitable role before spending on model work',()=>controlled(async(c,sent)=>{
  const refs=[await inventory(c,'versatile'),await inventory(c,'walk-only')];
  const call=client.callTool;
  client.callTool=async(name,args)=>{
    const r=await call(name,args);
    if (name==='motion_audition' && args.intent==='run') r.rlink.audition.candidates[1].intent=motionCue('run','conflict');
    return r;
  };
  const plan=await getBrief({actions:pair(),refs,returnNext:true},c);
  const walk=await runner(plan,c);
  const end=await runner(walk,c);
  assert.equal(end.stage,'shortlist');
  assert.deepEqual(end.items.map(m=>m.ref),[refs[1],refs[0]]);
  assert.deepEqual(end.items.map(m=>m.sha256),[sha('walk-only-clip'),sha('versatile-clip')]);
  assert.equal(end.budget.used.generations,0);
  assert.equal(end.budget.used.auditions,2);
  assert.equal(sent.some(x=>x.name==='kimodo_generate'),false);
}));
test('only the unfilled role is proposed and a repeated source cannot fill two roles',()=>controlled(async(c,sent)=>{
  const refs=[await inventory(c,'only-take')];
  const plan=await getBrief({actions:pair(),refs,returnNext:true},c);
  const v=await runner(await runner(plan,c),c);
  assert.equal(v.stage,'generate');
  assert.deepEqual(v.missing,['run']);
  const before=await getBrief({id:plan.briefId},c);
  assert.equal(before.items[0].ref,refs[0]);
  assert.equal(before.items[1].status,'duplicate_master');
  assert.equal(before.estimate.frameSteps,1440);
  const fresh=await runner(v,c,{rlinkWait:0});
  assert.equal(fresh.pending,true);
  assert.equal(sent.at(-1).args.promptBatch,undefined);
  assert.equal(sent.at(-1).args.segments.length,1);
  const next=await runner(fresh,c);
  const end=await runner(next,c);
  assert.equal(end.stage,'shortlist');
  assert.deepEqual(end.items.map(i=>i.source),['library','generated']);
  assert.equal(end.items[0].ref,refs[0]);
  assert.equal(end.budget.used.candidates,1);
}));

test('sets cap automatic discovery, prefer a rare duration and keep matching provisional until all roles have evidence',()=>controlled(async(c,sent)=>{
  const rare=complete(sha('rarity').slice(0,32),sha('75f'));
  Object.assign(rare.rlink.artifacts[0],{skeleton:'somaskel77',fidelity:'generated',candidate:1,frames:75});
  await status(rare,c);
  for (let i=0;i<14;i++) await inventory(c,'alternative'+i);
  const actions=[pair()[0],{activity:'stop',seconds:2.5}];
  const plan=await getBrief({actions,budget:{generations:0}},c);
  assert.deepEqual(plan.coverage,{scanned:15,total:15,considered:12,truncated:true});
  assert.equal(plan.budget.limits.frameSteps,0);
  assert.equal(plan.next.arguments.motions.length,11);
  assert.equal((await runner(plan,c)).ok,true);
  const part=await getBrief({id:plan.briefId},c);
  assert.equal(part.items[0].status,'matching');
  assert.equal(part.items[0].ref,undefined);
  assert.deepEqual(part.next.arguments.motions,rare.files);
  assert.equal(sent.filter(t=>t.name==='motion_audition').length,1);
  assert.equal(sent.some(t=>t.name==='kimodo_generate'),false);
}));

test('a foreign master, incomplete set, receipt mutation or resubmitted batch cannot be approved as a shortlist',()=>controlled(async(c,sent,cache)=>{
  const other=contextFor(fs.mkdtempSync(path.join(root,'other-set-')));
  const foreign=await inventory(other,'irrelevant');
  assert.equal((await getBrief({actions:pair(),refs:[foreign]},c)).code,'rlink.brief');
  const start=await getBrief({actions:pair(),returnNext:true},c);
  const pending=await runner(start,c,{rlinkWait:0});
  const task=cache.get(pending.id);
  task.rlink.artifacts[0].frames=30;
  task.rlink.promptBatch.frames[0]=30;
  const stale=await runner(pending,c);
  assert.equal(stale.stage,'stop');
  assert.deepEqual(stale.reasons,['scope_changed']);
  assert.equal(stale.next,undefined);
  assert.equal((await runner(start,c)).code,'rlink.brief');
  assert.equal(sent.filter(t=>t.name==='kimodo_generate').length,1);
  assert.equal(sent.some(t=>t.name==='motion_audition'),false);
  const revisit=await getBrief({id:start.briefId},other);
  assert.equal(revisit.code,'rlink.brief');
}));

test('planning is read-only, with feasibility before placement, audition and model work',()=>controlled(async(c,sent)=>{
  const inside={mode:'inside',joint:'body',radiusMetres:.1,boxMin:[0,0,0],boxMax:[1,2,1]};
  const contact={mode:'contact',joint:'right-hand',position:[.5,1,.5],toleranceMetres:.005,startFrame:5,endFrame:15};
  for (const [input,reason] of [
    [{activity:'interaction'},'missing_contact'],[{purpose:'carry'},'missing_contact'],
    [{purpose:'stairs',scene:[contact]},'missing_contact'],[{purpose:'passage'},'missing_space'],
    [{limits:{maxPenetrationMetres:.02}},'ground_required'],[{space:[{...inside,boxMax:[.15,2,2]}]},'box_too_small'],
    [{scene:[contact,{...contact,position:[.6,1,.5]}]},'contact_conflict'],
    [{scene:[contact],space:[{...inside,mode:'avoid'}]},'contact_blocked'],
    [{scene:[{...contact,endFrame:61}]},'window_outside_motion'],
    [{scene:[contact],fixedReach:[{joint:contact.joint,anchor:[-2,1,.5],maxMetres:.75}]},'reach_exceeded'],
    [{skeleton:'smplx22',biomechanics:{limits:[{metric:'leftWristTwist',kind:'hard',maxDegrees:60}]}},'unsupported_rig'],
    [{biomechanics:{limits:[{metric:'leftKneeFlexion',kind:'hard',maxDegrees:-1}]}},'angle_domain'],
    [{biomechanics:{limits:[{metric:'leftUpperArmSwing',kind:'hard',maxDegrees:-.1}]}},'angle_domain'],
    [{biomechanics:{limits:[{metric:'shoulderTilt',kind:'hard',minDegrees:91}]}},'angle_domain'],
    [{biomechanics:{limits:[{metric:'shoulderPelvisYaw',kind:'hard',minDegrees:180}]}},'angle_domain'],
    [{criteria:{pathMinMetres:6},limits:{maxRootStepMetres:.1}},'route_step_conflict'],
    [{criteria:{forwardMaxFraction:-.81,sidewaysMinFraction:.6}},'intent_conflict'],
    [{activity:'slide',lockFeet:true},'intent_conflict'],[{criteria:{speedMax:.1,displacementMinMetres:1}},'intent_conflict']
  ]) {
    const result=await getBrief(input,c);
    assert.equal(result.stage,'blocked',JSON.stringify(result));
    assert(result.reasons.includes(reason),reason);
    assert.equal(result.next,undefined);
  }
  for (const bad of [null,[],{steps:0},{samples:9},{budget:{reviews:-1}},{budget:{unknown:2}},
    {rootPath:[{frame:30,x:1,z:1},{frame:30,x:2,z:3}]},{criteria:{speedMin:1,speedMax:.8}},
    {biomechanics:{limits:[{metric:'hip',kind:'hard',maxDegrees:121}]}},{query:42},{id:'../secret'},{apiKey:'fake'}])
    assert.equal((await getBrief(bad,c)).code,'rlink.brief');
  const said=async(brief,prompt)=>(await getBrief(brief,c,prompt)).error;
  assert.match(await said({activity:'walk',seconds:6,prompt:'A person paces.'}),/^Put prompt beside brief, not inside it/);
  assert.match(await said({prompt:'x',phases:[{activity:'walk',seconds:2},{activity:'stop',seconds:2}]}),/^With phases there is no prompt for the whole take/);
  assert.match(await said({prompt:'x',timeMap:{}}),/^A timing edit takes no prompt\./);
  assert.match(await said({activity:'walk',guide:{},fps:30,'<b>':1}),/^brief has no field guide, fps\. Check the brief fields/);
  assert.match(await said(null),/^Check the brief fields/);
  const zero=await getBrief({activity:'walk',budget:{generations:0}},c);
  assert.equal(zero.stage,'stop');
  assert.equal(zero.estimate.frameSteps,0);
  assert.equal((await getBrief({activity:'walk',budget:{auditions:0}},c)).estimate.frameSteps,0);
  const plan=await getBrief({activity:'walk',seconds:4.1,samples:4,steps:20,budget:{frameSteps:4920}},c);
  assert.equal(plan.stage,'generate');
  assert.match(plan.next.arguments.segments[0].text,/walks/);
  assert.equal(plan.estimate.frames,123);
  assert.equal(plan.estimate.candidates,2);
  assert.equal(plan.estimate.frameSteps,4920);
  assert.equal(plan.estimate.providerTokens,null);
  assert.equal(sent.length,0);
  assert.equal(fs.readdirSync(storeOf(c.workingDir)).filter(x=>x.startsWith('brief-')).length,0);
}));

test('a rejected brief names the first wrong value and its limit',()=>controlled(async c=>{
  const take=(await status(complete(sha('named take').slice(0,32)),c)).rlink.artifacts[0];
  const walk={activity:'walk',seconds:2}, two=[walk,{activity:'stop',seconds:2}], edit={...walk,refs:[take.ref]};
  const patch={startFrame:0,endFrame:40,bodyPart:'right-arm',strength:.5,blendFrames:5};
  for (const [brief,said,prompt] of [
    [{...walk,seconds:'2'},'brief.seconds must be a number from 1 to 10. See hyperlink capabilities.'],
    [{...walk,steps:0},'brief.steps must be a whole number from 1 to 1000. '],
    [{...walk,device:'gpu'},'brief.device must be one of auto, cuda, cpu. '],
    [{...walk,showAll:'true'},'brief.showAll must be true or false. '],
    [{...walk,showAll:true,query:'jog'},'brief.query must be left out with showAll. '],
    [{...walk,budget:{reviews:5}},'brief.budget.reviews must be a whole number from 0 to 4. '],
    [{...walk,refs:['jobs/x/motion.npz']},'brief.refs[0] must be rlink:<run>:<index> from the library, or the path jobs/<id>/'],
    [{...walk,criteria:{speedMin:2,speedMax:1}},'brief.criteria.speedMin must be no more than speedMax. '],
    [{...walk,criteria:{height:1}},'brief.criteria.height must be left out, there is no such criterion. Known are framesMin, '],
    [{...walk,scene:[{joint:'left-hand',mode:'contact',position:[0,1,0]},{joint:'nose',mode:'contact',position:[0,1,0]}]},'brief.scene[1] must be {joint, mode: contact or avoid, '],
    [{...walk,limits:{maxRootStepMetres:99}},'brief.limits.maxRootStepMetres must be a number from 0 to '],
    [{...walk,style:null},'brief.style must be left out when it has no value. '],
    [walk,'prompt must be one English line of at most 420 characters. ','two\nlines'],
    [{phases:[walk]},'brief.phases must be a list of 2 to 8 phases. '],
    [{phases:two,transition:30},'brief.transition must be a whole number from 1 to 29. '],
    [{phases:two,seconds:4},'brief.seconds must be set in each phase, not for the whole take. '],
    [{phases:[walk,{...walk,seconds:12}]},'brief.phases[1].seconds must be a number from 1 to 10. '],
    [{phases:[walk,{...walk,criteria:{speedMin:-1}}]},'brief.phases[1].criteria.speedMin must be a number from 0 to 1000. '],
    [{...edit,patch:{...patch,endFrame:15}},'brief.patch.endFrame must be a whole number from 30 to 60, because a patch covers 30 to 300 frames of this 60 frame take. ','He waves.'],
    [{...edit,patch},'prompt must be one English line of at most 420 characters that says what the patch shows. '],
    [{...edit,timeMap:{startFrame:0,endFrame:60,keys:[]},groundMetres:0},'brief.timeMap must be {startFrame,endFrame,keys:'],
    [{actions:[walk]},'brief.actions must be a list of 2 to 7 actions. '],
    [{actions:[walk,{activity:'run',seconds:0}]},'brief.actions[1].seconds must be a number from 1 to 10. See capabilities with query=actions.'],
    [{actions:[walk,{activity:'run',seconds:2}],steps:0},'brief.steps must be a whole number from 1 to 1000. '],
    [{actions:[walk,{activity:'run',seconds:2}],budget:{repairs:1}},'brief.budget.repairs must be 0 for a set. '],
    [{actions:two},'prompt must be left out in a set of actions. ','He walks.'],
    // A misplaced field does not hide the next mistake.
    [{...walk,prompt:'He walks.',purpose:'to walk'},'Put prompt beside brief, not inside it: {action:"brief",prompt,brief}. brief.purpose must be one of general, '],
    [{...walk,fps:30,samples:9},'brief has no field fps. brief.samples must be a whole number from 1 to 8. ']
  ]) {
    const reply=await getBrief(brief,c,prompt);
    assert.equal(reply.code,'rlink.brief');
    assert(reply.error.startsWith(said),JSON.stringify([said,reply.error]));
  }
  // Values are never repeated, and a name that is not a word is not either.
  const {error}=await getBrief({...walk,criteria:{'<img src=x>':1}},c);
  assert(!error.includes('<img'),error);
}));

test('a brief takes the path of a delivered take where a ref is expected, and both name the same work',()=>controlled(async(c,sent,cache)=>{
  const value=complete(sha('take by path').slice(0,32),sha('take by path'));
  Object.assign(value.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  cache.set(value.id,value);
  const {ref,path:file}=(await status(value,c)).rlink.artifacts[0];
  const dry={activity:'walk',seconds:2,budget:{generations:0,candidates:0}};
  const byRef=await getBrief({...dry,refs:[ref]},c), byPath=await getBrief({...dry,refs:[file]},c);
  assert.deepEqual([byPath.stage,byPath.briefId],['audition',byRef.briefId],JSON.stringify(byPath));
  assert.match((await getBrief({...dry,refs:[ref,file]},c)).error,/^brief\.refs must be a list without repeated takes/);
  assert.match((await getBrief({...dry,refs:['jobs/'+'9'.repeat(32)+'/motion.npz']},c)).error,/^brief\.refs\[0\] must be rlink:/);
}));

test('the guides describe every field a brief accepts, with the real defaults',async()=>{
  const guide=async query=>{
    const {brief}=await link.inspect({action:'capabilities',...(query?{query}:{})},ctx,config);
    return brief;
  };
  const intent=app.RuyiMotionIntent, full=await guide(), plan=intent.compile({activity:'walk'},undefined,{},sha);
  const text=JSON.stringify([full,await guide('sequence'),await guide('edits'),await guide('actions')]);
  for (const field of [...intent.optionKeys,'phases','transition','patch','timeMap','suggestTimeMap','actions'])
    assert.match(text,new RegExp('\\b'+field+'\\b'),field);
  assert(full.settings.includes(`steps 1 to 1000 (default ${plan.steps}), seed (${plan.seed}), device auto, cuda or cpu (${plan.device})`),full.settings);
  assert(full.settings.includes(`(${plan.skeleton}), lockFeet true to hold planted feet (${plan.lockFeet})`));
  assert.doesNotMatch(text,/documentation is complete/);
  const two=[{activity:'walk',seconds:1},{activity:'stop',seconds:1}];
  assert.equal(app.RuyiMotionSequence.compile({phases:two},{},sha).sequence.transition,5);
  assert.match((await guide('sequence')).settings,/^Beside phases: transition .* 1 to 29 \(default 5\)/);
});

test('the metric guide does not repeat the brief guide, and an unknown name lists the guides',async()=>{
  const read=query=>link.inspect({action:'capabilities',query},ctx,config);
  const full=await read(undefined), metrics=await read('motion');
  assert.deepEqual(Object.keys(metrics.brief),['criteria','constraints','path']);
  assert.equal(metrics.brief.criteria,full.brief.criteria);
  assert.match(metrics.guide,/Omit query for how to write a brief/);
  assert(JSON.stringify(metrics).length<JSON.stringify(full).length*.6);
  assert.match((await read('summary')).guide,/^Before a brief read capabilities without query, the full guide\. motion adds only units/);
  const unknown=await read('walking');
  assert.deepEqual([unknown.ok,unknown.code,unknown.brief],[false,'rlink.query',undefined]);
  for (const query of unknown.queries) assert.equal((await read(query)).ok,true,query);
  assert((await read(' ')).brief.action);
});

test('an engine without auditions gets no ticket, and planning goes on while none is connected',()=>controlled(async c=>{
  const ask=()=>getBrief({activity:'walk',seconds:2},c);
  assert.equal((await ask()).next.tool,'kimodo_generate');
  const tools=client.tools;
  for (const old of [tools.filter(t=>t.name!=='motion_audition'),
      tools.map(t=>t.name==='kimodo_generate'?{name:t.name,inputSchema:{type:'object',properties:{device:{}}}}:t)]) {
    client.tools=old;
    const reply=await ask();
    assert.deepEqual([reply.ok,reply.next],[false,undefined]);
    assert.match(reply.error,/needs Motion Engine 2\.0 or later/);
  }
  app.mcpClients.delete(serverId);
  try { assert.equal((await ask()).next.tool,'kimodo_generate'); }
  finally { app.mcpClients.set(serverId,client);client.tools=tools; }
}));

test('a stop for budget names the ceiling that was reached',()=>controlled(async c=>{
  const walk={activity:'walk',seconds:2,returnNext:true};
  const set=await getBrief({actions:[{activity:'walk',seconds:2},{activity:'run',seconds:2}],budget:{candidates:1}},c);
  assert.deepEqual([set.reasons,set.budget.exhausted],[['insufficient_budget'],['candidates']]);
  for (const [budget,names] of [[{auditions:0},['auditions']],[{generations:0},['generations']],[{candidates:0},['candidates']],
      [{frameSteps:10},['frameSteps']]]) {
    const reply=await getBrief({...walk,budget},c);
    assert.deepEqual([reply.stage,reply.reasons],['stop',['insufficient_budget']]);
    for (const name of names) assert(reply.budget.exhausted.includes(name),JSON.stringify([budget,reply.budget]));
    assert(!reply.budget.exhausted.includes('reviews'));
  }
  let step=await getBrief({...walk,budget:{reviews:0}},c);
  for (let n=0;step.next && n<4;n++) step=await runner(step,c);
  assert.deepEqual([step.stage,step.reasons.includes('insufficient_budget'),step.budget.exhausted],['stop',true,['reviews']],JSON.stringify(step));
}));

test('a preview is named with its film and its sheet of stills on disk',()=>controlled(async(c,sent,cache)=>{
  versioned(cache);
  const engine=client.callTool;
  client.callTool=async(name,args)=>{
    const out=await engine(name,args);
    if (name!=='kimodo_review') return out;
    const film=out.rlink.artifacts[0], file=film.path.replace('review.mp4','sheet.png');
    out.files.push(file);
    out.rlink.artifacts.push({...film,type:'image',path:file,sha256:sha(file)});
    return out;
  };
  const onDisk=(name,file)=>path.join(fs.realpathSync.native(root),'studio','motions',name,file);
  const films=()=>sent.filter(x=>x.name==='kimodo_review').map(x=>sha(schema+'/motion/'+x.args.idempotencyKey).slice(0,32));
  let step=await getBrief({phases:windup(),samples:2,showAll:true,returnNext:true},c);
  for (let n=0;step.next && n<8;n++) step=await runner(step,c);
  assert(step.versions,JSON.stringify(step));
  const [one,two]=films();
  assert.deepEqual(step.versions.map(v=>v.previews.map(p=>[p.path,p.sheet])),
    [one,two].map(id=>[[onDisk(id,'review.mp4'),onDisk(id,'sheet.png')]]),JSON.stringify(step));
  assert.equal(step.preview.path,onDisk(two,'review.mp4'));
  const again=await getBrief({id:step.briefId},c);
  assert.equal(again.versions[0].previews[0].path,onDisk(one,'review.mp4'));
  assert(await shows(again));
  // One take, whose preview comes from the brief before.
  const solo=await getBrief({phases:windup().map(({prompt,...p})=>p),refs:[step.versions[0].ref],showAll:true,budget:{generations:0,candidates:0}},c);
  const end=await until(solo.briefId,c,undefined,solo);
  assert.deepEqual([end.versions[0].previews[0].path,end.versions[0].previews[0].sheet],[onDisk(one,'review.mp4'),onDisk(one,'sheet.png')]);
}));

test('the model gets short library rows, and whole ones for a named run',async()=>{
  const {context,submit,base,patch,failure}=recoveryFixture();
  Object.assign(base.rlink.artifacts[0],{skeleton:'somaskel77',metrics:{maxRootStepMetres:.1,peakRotationDegrees:20},
    profile:{startSupport:'both',endSupport:'left',horizontalPathMetres:1,averageSpeedMetresPerSecond:.5,turnDegrees:0}});
  const first=(await submit(base)).rlink;
  await submit(patch);
  const tool=args=>app.toolCall('hyperlink',{action:'library',...args},{...context,config});
  const whole=await link.inspect({action:'library'},context,config), short=await tool({});
  assert.deepEqual([short.total,short.items.map(r=>r.ref)],[whole.total,whole.items.map(r=>r.ref)],JSON.stringify(short));
  const row=short.items.find(r=>r.run===first.run);
  assert.deepEqual([row.sha256,row.digest,row.frames,row.skeleton,row.profile.endSupport],[base.rlink.artifacts[0].sha256,first.digest,60,'somaskel77','left']);
  for (const key of ['metrics','analysis','repair','seams','timing','checks']) assert.equal(row[key],undefined,key);
  assert.match(short.details,/Add run/);
  assert.deepEqual((await tool({run:first.run})).items[0].metrics.maxRootStepMetres,.1);
  assert(whole.items.every(r=>Array.isArray(r.checks)),'the page still gets every field');
  await submit(failure);
});

test('an answer carries the numbers of an edit once, and the ones behind a join',async()=>{
  const {submit,base,a,compose}=recoveryFixture();
  await submit(base);
  const value=compose(sha('joined').slice(0,32),[[a,0,40],[a,20,60,10]]);
  const metrics={maxRootStepMetres:.1,peakRotationDegrees:20}, timing={schema:'ruyi.motion.timing.v1',lane:'cpu',totalMs:25};
  const feet={method:'stepped',alignedOn:'left foot',slides:[{foot:'left',startFrame:30,endFrame:35,metres:.12,inSource:false}]};
  const phase={scoreBefore:4.05,scoreAfter:3.82,meanSupportMismatch:.7};
  const repair={evaluationSpace:'travel',fixedSupport:true,status:'unchanged',lockFeet:false,repairSeams:true,
    stages:[{stage:'seam_root',status:'skipped',affectedFrames:0,maxCorrectionMetres:0,reason:'no_correction'}],before:metrics,after:metrics,delivered:metrics};
  Object.assign(value.rlink.artifacts[0],{metrics,repair});
  Object.assign(value.rlink,{timing,seams:[{startFrame:30,endExclusive:40,maxRootStepMetres:.1,phase,feet,
    sourceHorizontalAcceleration:6.4,note:'x'.repeat(400)}]});
  value.timing=timing;
  value.result={frames:70,metrics,repair,warnings:['Rough joins.'],
    seams:[{startFrame:30,frames:10,headingDeltaDegrees:14.9,headingAlignedBy:'body',phase,feet}]};
  const answer=await submit(value);
  assert.deepEqual([answer.ok,answer.result,answer.timing],[true,{frames:70,warnings:['Rough joins.']},undefined],JSON.stringify(answer));
  assert.equal(answer.rlink.timing.totalMs,25);
  assert.deepEqual([answer.rlink.artifacts[0].metrics.maxRootStepMetres,answer.rlink.artifacts[0].repair.status],[.1,'unchanged']);
  const [seam]=answer.rlink.seams;
  assert.deepEqual([seam.phase,seam.feet,seam.sourceHorizontalAcceleration,seam.headingDeltaDegrees,seam.headingAlignedBy,seam.note],
    [phase,feet,6.4,14.9,'body',undefined]);
  // Without the same numbers in the receipt nothing is left out.
  delete value.rlink.artifacts[0].metrics;
  value.id=value.rlink.jobId=sha('alone').slice(0,32);
  const lone=compose(value.id,[[a,0,40]]);
  lone.result={metrics,seams:[]};
  assert.deepEqual((await submit(lone)).result,{metrics,seams:[]});
});

test('controlled tickets pin a single submission through contention, resume and preview without keeping the prompt',()=>controlled(async(c,sent)=>{
  const prompt='An original character walks naturally past an unmarked reference.';
  const request={activity:'walk',style:'restrained',seed:71,steps:12,samples:2,query:'PRIVATE TAG',
    device:'cpu',rootPath:[{frame:0,x:0,z:0},{frame:59,x:0,z:1.5}],budget:{candidates:1}};
  const plan=await getBrief(request,c,prompt),id=plan.briefId;
  assert.equal(plan.stage,'generate',JSON.stringify(plan));
  assert.equal((await getBrief({id},c)).next.promptRequired,true);
  const wrong={...c,session:{...c.session,id:'not-owner'}};
  assert.equal((await getBrief({id},wrong)).ok,false);
  assert.equal((await runner(plan,wrong)).ok,false);
  assert.equal((await runner(plan,c,{samples:8})).ok,false);
  assert.equal((await runner(plan,c,{segments:[{text:'Someone runs.',seconds:2}]})).ok,false);
  assert.equal((await runner(plan,{...c,canPoll:()=>false})).ok,false);
  assert.equal(sent.length,0);
  const results=await Promise.all([runner(plan,c,{rlinkWait:0}),runner(plan,c,{rlinkWait:0})]);
  assert.equal(sent.length,1,JSON.stringify(results));
  assert.equal(results.filter(r=>r.pending).length,1);
  assert.equal(sent[0].args.samples,1);
  assert.equal(sent[0].args.review,false);
  assert.equal(sent[0].args.constraints[0].type,'root2d');
  assert.deepEqual(sent[0].args.constraints[0].smooth_root_2d,[[0,0],[0,1.5]]);
  assert.equal(sent[0].args.rlinkBrief,undefined);
  assert.equal((await runner(plan,c)).ok,false);
  const pending=await getBrief({id},c);
  assert.equal(pending.stage,'resume',JSON.stringify(pending));
  assert.equal(pending.budget.used.frameSteps,720);
  assert.equal((await runner(pending,c,{id:'9'.repeat(32)})).ok,false);
  const done=await runner(pending,c);
  assert.equal(done.state,'done',JSON.stringify(done));
  assert(!JSON.stringify(done).includes('motion.npz'));
  const audit=await getBrief({id},c);
  assert.equal(audit.stage,'audition',JSON.stringify(audit));
  const scored=await runner(audit,c);
  assert.equal(scored.eligibility.eligible,1,JSON.stringify(scored));
  assert.equal(scored.eligibility.recommendedIndex,1);
  const review=await getBrief({id},c);
  assert.equal(review.stage,'review',JSON.stringify(review));
  assert.equal((await runner(review,c)).state,'done');
  const ready=await getBrief({id},c);
  assert.equal(ready.stage,'ready',JSON.stringify(ready));
  assert.equal(ready.preview.full,true);
  assert.equal(ready.reviewRequired,true);
  assert.equal(ready.next,undefined);
  assert.equal((await getBrief(request,c,prompt)).stage,'ready');
  assert.equal((await runner(review,c)).ok,false);
  assert.deepEqual(sent.map(x=>x.name),['kimodo_generate','kimodo_status','motion_audition','kimodo_review']);
  const dir=storeOf(c.workingDir);
  for (const f of fs.readdirSync(dir)) {
    const payload=fs.readFileSync(path.join(dir,f),'utf8');
    assert(!payload.includes(prompt) && !payload.toUpperCase().includes('PRIVATE TAG'));
  }
  const rootClaim=path.join(dir,'brief-'+id+'-01.json');
  const damaged=JSON.parse(fs.readFileSync(rootClaim,'utf8'));
  damaged.cost.frameSteps=0;
  fs.writeFileSync(rootClaim,JSON.stringify(damaged));
  assert.equal((await getBrief({id},c)).ok,false);
  assert.equal((await runner(plan,c)).ok,false);
  assert.equal(sent.length,4);
}));

test('reuse can finish with a zero model budget and cannot upgrade a stale path into a new audition',()=>controlled(async(c,sent)=>{
  const first=complete(sha('reuse-in-brief').slice(0,32));
  Object.assign(first.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const a=(await status(first,c)).rlink.artifacts[0];
  const plan=await getBrief({activity:'walk',refs:[a.ref],budget:{generations:0,candidates:0,reviews:0}},c);
  assert.equal(plan.stage,'audition',JSON.stringify(plan));
  assert.equal(plan.estimate.frameSteps,0);
  assert.equal(plan.matches[0].verified,false);
  const attempted=await runner(plan,c);
  assert.equal(attempted.eligibility.eligible,1);
  assert.equal(sent[1].args.expectedSources[a.path],a.sha256);
  const final=await getBrief({id:plan.briefId},c);
  assert.equal(final.stage,'stop');
  assert.equal(final.candidate,a.ref);
  assert.equal(final.budget.used.generations,0);
  assert(final.reasons.includes('review_required'));
  const another=await getBrief({activity:'idle',refs:[a.ref]},c);
  const stale=complete(first.id,sha('changed'));
  assert.equal((await status(stale,c)).rlink.state,'invalid');
  assert.equal((await runner(another,c)).ok,false);
  assert.equal((await getBrief({id:plan.briefId},c)).stage,'stop');
  assert.equal(sent.filter(x=>x.name==='motion_audition').length,1);
}));

test('the agent sees motion planning guidance only when a current engine and its project tools are offered',()=>{
  const file=path.join(registry,'kimodo.json'), prior=fs.readFileSync(file);
  const tools=[{type:'function',function:{name:'hyperlink'}}];
  const prompt=(cfg,catalog=tools)=>app.buildVolatileParts({model:'fixture'},catalog,{},cfg);
  try {
    assert.doesNotMatch(prompt(config),/rlinkBrief/);
    fs.writeFileSync(file,JSON.stringify({...JSON.parse(prior),version:'2.0.0'}));
    app.invalidateToolboxCache();
    for (const locale of ['en-US','zh-CN']) {
      assert.match(prompt({...config,locale}),/rlinkBrief/);
      assert.match(prompt({...config,locale}),/motion_audition/);
    }
    for (const excluded of [{privacyModeV1:'strict'},{toolbox:{disabled:['kimodo']}}])
      assert.doesNotMatch(prompt({...config,...excluded}),/rlinkBrief/);
    assert.doesNotMatch(prompt(config,[]),/rlinkBrief/);
    for (const title of ['做一套角色走路、转身和急停','Ruyi Motion Engine','请检查滑脚','skeletal animation']) {
      assert(app.classifyToolPacks(title,[],config).includes('hyperlink'));
      assert(!app.classifyToolPacks(title,[],disabled.config).includes('hyperlink'));
    }
    assert(!app.classifyToolPacks('What is the motion of the moon?',[],config).includes('hyperlink'));
  } finally { fs.writeFileSync(file,prior);app.invalidateToolboxCache(); }
});

test('fixed hand contacts can rule out an impossible prop without guessing body dimensions',()=>controlled(async(c,sent)=>{
  const left={joint:'left-hand',mode:'contact',position:[-.3,1,0],startFrame:10,endFrame:20,toleranceMetres:.01};
  const right={...left,joint:'right-hand',position:[.3,1,0]};
  const box={anchor:'both-hands',sizeMetres:[.8,.3,.4],offsetMetres:[0,0,.5],
    obstacles:[{boxMin:[.32,.8,.4],boxMax:[.5,1.3,.6]}]};
  const plan=(props,scene=[left,right])=>getBrief({activity:'walk',purpose:'carry',scene,
    criteria:{grip:{distanceMetres:.6,toleranceMetres:.025},carriedBox:{...box,...props}}},c);
  assert((await plan({})).reasons.includes('contact_blocked'));
  assert.equal((await plan({sizeMetres:[.6,.3,.4]})).stage,'generate');
  assert.equal((await plan({toleranceMetres:.07})).stage,'generate');
  assert.equal((await plan({},[left,{...right,startFrame:20,endFrame:35}])).stage,'generate');
  assert((await plan({startFrame:60})).reasons.includes('window_outside_motion'));
  for (const bad of [{anchor:'pelvis'},{sizeMetres:[1,1,0]},{sizeMetres:[10,2,11]},{obstacles:[]},
    {obstacles:[{boxMin:[0,1,0],boxMax:[1,1,1]}]},{toleranceMetres:.251},{offsetMetres:[0,0,11]}])
    assert.equal((await plan(bad)).ok,false);
  assert.equal(sent.length,0);
}));

test('the optional reference is outside the shortlist, pinned to the source and never silently lost',()=>controlled(async(c,sent)=>{
  const sample=async(label,digest=sha(label),skeleton='somaskel77')=>{
    const row=complete(sha('ref/'+label).slice(0,32),digest);
    Object.assign(row.rlink.artifacts[0],{fidelity:'generated',skeleton,candidate:1});
    return (await status(row,c)).rlink.artifacts[0];
  };
  const a=await sample('draft'),b=await sample('guide'),same=await sample('copy',a.sha256);
  const plan=r=>getBrief({activity:'walk',refs:[a.ref],referenceRef:r},c);
  const p=await plan(b.ref);
  assert.equal(p.stage,'audition');
  assert.deepEqual(p.next.arguments.motions,[a.path]);
  assert.equal(p.matches[0].sha256,a.sha256);
  assert.equal(p.matches[0].candidate,1);
  assert.equal(p.reference?.sha256,b.sha256);
  assert((await plan(a.ref)).reasons.includes('duplicate_reference'));
  assert((await plan(same.ref)).reasons.includes('duplicate_reference'));
  assert((await plan('rlink:'+'e'.repeat(32)+':0')).reasons.includes('reference_unavailable'));
  assert.equal((await plan('C:/guide.npz')).ok,false);
  // The deliberately old fixture omits the reference in its reply.
  await runner(p,c);
  assert.deepEqual(sent.at(-1).args.expectedSources,{[a.path]:a.sha256,[b.path]:b.sha256});
  assert.equal(sent.at(-1).args.reference,b.path);
  assert.equal((await getBrief({id:p.briefId},c)).stage,'stop');
}));

test('inline next proposals remove extra planning queries without authorizing the next job or resetting a budget',()=>controlled(async(c,sent)=>{
  const base={activity:'walk',samples:1,device:'cpu',budget:{generations:1,candidates:1}};
  const first=await getBrief({...base,returnNext:true},c);
  const id=first.briefId;
  assert.equal((await getBrief(base,c)).briefId,id);
  assert.equal((await getBrief({...base,returnNext:'true'},c)).ok,false);
  const pending=await runner(first,c,{rlinkWait:0});
  assert.equal(pending.pending,true);
  assert.equal(sent.length,1);
  assert.equal(pending.next.arguments.rlinkBrief.returnNext,true);
  const done=await runner(pending,c);
  assert.equal(done.stage,'audition');
  assert.equal(done.next.tool,'motion_audition');
  assert.equal(done.next.arguments.rlinkBrief.returnNext,true);
  assert.equal(sent.length,2);
  assert.equal((await runner(done,c,{motions:[]})).ok,false);
  const scored=await runner(done,c);
  assert.equal(sent.length,3);
  assert.equal(scored.next.tool,'kimodo_review');
  assert.equal(scored.eligibility.intentStatus,'supported');
  assert.deepEqual((await getBrief({id,returnNext:true},c)).next,scored.next);
  assert.equal((await runner(done,c)).ok,false);
  const ready=await runner(scored,c);
  assert.equal(ready.next,undefined);
  assert.equal(ready.stage,'ready');
  assert.equal(ready.preview.full,true);
  assert.equal(ready.reviewRequired,true);
  assert.equal(ready.budget.used.generations,1);
  assert.equal(ready.budget.used.reviews,1);
  assert.deepEqual(ready.budget.used,(await getBrief({...base,returnNext:false},c)).budget.used);
  assert.equal(sent.length,4);
}));

test('audition rejects invented style votes, invalid wrist timing and swapped or missing reference bindings',()=>{
  const names=['a','b','guide'].map(k=>'jobs/'+sha(k).slice(0,32)+'/motion.npz');
  const sourceHashes=Object.fromEntries(names.map(s=>[s,sha(s)]));
  const metric=['leftElbowFlexion','rightElbowFlexion','leftKneeFlexion','rightKneeFlexion',
    'trunkLean','pelvisTilt','shoulderTilt','shoulderPelvisYaw'];
  const reference={schema:'ruyi.motion.reference.v1',status:'ready',advisoryOnly:true,sourceSha256:sha(names[2]),weight:.35,
    angleCount:metric.length,frames:60,fps:30,joints:77,skeleton:'somaskel77',angles:metric.map(key=>({
      metric:key,p05Degrees:10,p50Degrees:25,p95Degrees:40,spanDegrees:30}))};
  Object.assign(reference.angles.at(-1),{p05Degrees:170,p50Degrees:-179,p95Degrees:-160});
  const candidates=[1,2].map(i=>({index:i,sha256:sha(names[i-1]),frames:60,fps:30,joints:77,score:90,selectionScore:76,
    checks:{criteria:'passed'},status:'passed',eligible:true,issues:[],issueCount:0,
    reference:{status:'compared',score:50,phaseOffsetFraction:.125,
      components:{pose:50,dynamics:50,tempo:50,phase:50,support:null}},
    metrics:{carriedBoxPenetrationMetres:.001,carriedBoxObstacle:1,carriedBoxPeakFrame:40,
      carriedBoxPeakFraction:.75,carriedBoxMeasuredFrames:60}}));
  const body={schema:'ruyi.motion.audition.v1',status:'passed',count:2,eligibleCount:2,recommendedIndex:1,
    reference,candidates,reviewRequired:true};
  let differs;
  const run=mutate=>{
    const v=structuredClone(body);
    mutate(v,v.candidates[0]);
    return app.RuyiMotionAssessment.audition({audition:v,sources:names,sourceHashes},{},require('node:util').isDeepStrictEqual,differs=new Set());
  };
  assert.equal(run(()=>{}).reference.angles.length,8);
  assert.equal(differs.size,0);
  // Another way to score is the business of the engine. It is named, not refused.
  for (const other of [v=>v.reference.weight=.5,(v,c)=>c.reference.components.support=99,(v,c)=>c.reference.score=100,(v,c)=>c.selectionScore=100]) {
    assert.ok(run(other),other.toString());
    assert.ok(differs.has('score'),other.toString());
  }
  for (const bad of [v=>delete v.reference,v=>v.reference.weight=2,v=>v.reference.advisoryOnly=false,
    v=>v.reference.sourceSha256=sha(names[0]),v=>v.reference.angles[0].metric='unknown',
    v=>v.reference.angles[0].spanDegrees=-30,(v,c)=>c.reference.score=101,
    (v,c)=>c.reference.phaseOffsetFraction=.6,(v,c)=>c.selectionScore=-1,
    (v,c)=>c.metrics.carriedBoxPeakFrame=59,(v,c)=>c.metrics.carriedBoxPeakFraction=1,
    (v,c)=>c.metrics.carriedBoxObstacle=0,(v,c)=>c.metrics.carriedBoxMeasuredFrames=0])
    assert.equal(run(bad),undefined);
  const partial=app.RuyiMotionBrief.compact({id:sha('x')},{state:'partial'}, {},false);
  assert.equal(partial.ok,false);
  assert.equal(partial.partial,true);
});

test('an audition ranks a skating take below a steadier one with a slightly lower score',()=>{
  const names=[1,2].map(i=>'jobs/'+String(i).repeat(32)+'/motion.npz');
  const sourceHashes=Object.fromEntries(names.map(n=>[n,sha(n)]));
  const take=(index,score,footSlideMetres)=>({index,sha256:sha(names[index-1]),frames:60,fps:30,joints:77,score,
    checks:{criteria:'passed'},status:'passed',eligible:true,issues:[],issueCount:0,metrics:{...(footSlideMetres===undefined?{}:{footSlideMetres})}});
  let differs;
  const run=(...candidates)=>app.RuyiMotionAssessment.audition({audition:{schema:'ruyi.motion.audition.v1',status:'passed',count:2,
    eligibleCount:2,recommendedIndex:candidates[0].index,reviewRequired:true,candidates},sources:names,sourceHashes},{},require('node:util').isDeepStrictEqual,differs=new Set());
  // Where the engine orders them in another way, its order stays and the difference is named.
  const other=(...candidates)=>{ const read=run(...candidates); return read && [read.candidates.map(c=>c.index),read.recommendedIndex,[...differs].sort()]; };
  assert.equal(run(take(2,99.4,.27),take(1,99.5,.3)).candidates[0].metrics.footSlideMetres,.27);
  assert.equal(differs.size,0);
  assert.deepEqual(other(take(1,99.5,.3),take(2,99.4,.27)),[[1,2],1,['order','recommendation']]);
  assert.equal(run(take(2,10,-5),take(1,99.5,.3)),undefined);
  // Engines without the measurement keep the order of their scores.
  assert.equal(run(take(1,99.5),take(2,99.4)).recommendedIndex,1);
  assert.deepEqual(other(take(2,99.4),take(1,99.5)),[[2,1],2,['order','recommendation']]);
});

test('a technically valid run cannot impersonate a stop even when the style score is excellent',()=>controlled(async(c,sent)=>{
  const a=complete(sha('wrong-intent').slice(0,32));
  Object.assign(a.rlink.artifacts[0],{skeleton:'somaskel77',fidelity:'generated'});
  const {ref}=(await status(a,c)).rlink.artifacts[0];
  const base={activity:'stop',refs:[ref],budget:{generations:0,repairs:1,reviews:1}};
  const p=await getBrief(base,c);
  assert.equal(p.stage,'audition');
  const r=await runner(p,c);
  // The numbers passed. A take that is not a stop is still no usable one.
  assert.deepEqual([r.quality_gate,r.eligibility.numericalStatus,r.eligibility.status,r.eligibility.eligible],['fail','passed','failed',0]);
  assert.equal(r.eligibility.recommendedIndex,null);
  assert.equal(r.eligibility.intentStatus,'conflict');
  const final=await getBrief({id:p.briefId},c);
  assert.equal(final.stage,'stop');
  assert.deepEqual(final.reasons,['intent_conflict']);
  assert.equal(final.next,undefined);
  assert.equal(final.candidate,undefined);
  assert.equal(final.budget.used.reviews,0);
  const inScope=await getBrief({...base,budget:{generations:1,candidates:1}},c);
  await runner(inScope,c);
  assert.equal((await getBrief({id:inScope.briefId},c)).stage,'generate');
  assert.deepEqual(sent.map(t=>t.name),['kimodo_status','motion_audition','motion_audition']);
  assert.equal((await getBrief({activity:'turn',criteria:{absTurnMinDegrees:90,turnMaxDegrees:30,turnMinDegrees:-30}},c)).stage,'blocked');
}));

test('untagged masters can be checked once when affordable without widening explicit filters or consuming the last required audit',()=>controlled(async(c,sent)=>{
  const a=complete(sha('no labels').slice(0,32));
  Object.assign(a.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const m=(await status(a,c)).rlink.artifacts[0];
  const base={activity:'walk',budget:{generations:0,candidates:0,auditions:1}};
  const ordinary=await getBrief(base,c);
  assert.equal(ordinary.stage,'audition');
  assert.equal(ordinary.matches.length,1);
  assert.equal(ordinary.matches[0].ref,m.ref);
  assert.equal(ordinary.matches[0].discovered,true);
  assert.equal(ordinary.matches[0].verified,false);
  assert.equal((await getBrief({...base,query:'do not widen this term'},c)).stage,'stop');
  assert.equal((await getBrief({activity:'walk',budget:{auditions:1}},c)).stage,'generate');
  assert.equal((await getBrief({activity:'general',budget:{generations:0}},c)).stage,'stop');
  assert.equal(sent.length,1);
  const check=await runner(ordinary,c);
  assert.equal(check.eligibility.intentStatus,'supported');
  assert.equal((await getBrief({id:ordinary.briefId},c)).stage,'review');
  assert.equal(sent.length,2);
}));

test('the published preflight examples compile without dispatching or reserving any engine work',()=>controlled(async(c,sent)=>{
  const file=path.join(__dirname,'../../docs/architecture/ruyi-hyperlink-motion-workflow.md');
  const samples=[...fs.readFileSync(file,'utf8').matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)];
  assert(samples.length>=4);
  for (const [,json] of samples) {
    const args=JSON.parse(json);
    const plan=await link.inspect(args,c,c.config);
    assert.equal(plan.ok,true,JSON.stringify(plan));
    assert.equal(plan.executed,false);
    assert.equal(plan.stage,args.brief.budget.generations?'generate':'stop',JSON.stringify(plan));
    assert.equal(plan.budget.used.frameSteps,0);
  }
  assert.equal(sent.length,0);
  assert.equal(fs.readdirSync(storeOf(c.workingDir)).filter(f=>f.startsWith('brief-')).length,0);
}));

test('movement evidence is ordered inside each hard tier and cannot be invented by a higher score',()=>{
  const paths=['first','second'].map(x=>'jobs/'+sha(x).slice(0,32)+'/motion.npz');
  const sourceHashes=Object.fromEntries(paths.map(p=>[p,sha(p)]));
  const run=mutate=>{
    const candidates=[1,2].map(index=>({index,sha256:sha(paths[index-1]),frames:60,joints:77,fps:30,status:'passed',
      eligible:true,score:index===1?2:100,issueCount:0,checks:{criteria:'passed'},issues:[],
      metrics:{startSpeedMetresPerSecond:1.4},intent:motionCue('walk',index===1?'supported':'conflict')}));
    const v={schema:'ruyi.motion.audition.v1',status:'passed',count:2,eligibleCount:2,recommendedIndex:1,
      reviewRequired:true,intent:'walk',candidates};
    mutate(v,candidates[0].intent);
    return app.RuyiMotionAssessment.audition({audition:v,sources:paths,sourceHashes},{},require('node:util').isDeepStrictEqual,differs=new Set());
  };
  let differs;
  assert.equal(run(()=>{}).recommendedIndex,1);
  const signed=(raw,rounded)=>run((v,c)=>{
    c.signals.forwardFraction=rounded;
    v.candidates[0].metrics.forwardFraction=raw;
  });
  assert.equal(signed(-.7654321,-.765432).candidates[0].metrics.forwardFraction,-.7654321);
  assert.equal(signed(0,0).candidates[0].intent.signals.forwardFraction,0);
  assert.equal(signed(null,null).candidates[0].intent.signals.forwardFraction,null);
  for (const pair of [[-1.01,-1.01],[.3,-.3],[.2,null],[null,0]]) assert.equal(signed(...pair),undefined);
  const grip=(frame,fraction)=>run(v=>Object.assign(v.candidates[0].metrics,{
    gripErrorMetres:.02,gripPeakFrame:frame,gripPeakFraction:fraction}));
  assert.equal(grip(58,.75).candidates[0].metrics.gripPeakFraction,.75);
  for (const pair of [[59,.1],[1,1],[2,-.1],[2,null],[null,null]]) assert.equal(grip(...pair),undefined);
  assert.ok(run(v=>v.candidates.reverse()));
  assert.deepEqual([...differs],['order']);
  assert.equal(run(v=>v.recommendedIndex=2).recommendedIndex,null,'a take that contradicts the wish is not the pick, whatever the score');
  assert.deepEqual([...differs],['recommendation']);
  for (const bad of [v=>v.intent='stop',v=>delete v.candidates[0].intent,
    (v,c)=>c.score=15,(v,c)=>c.signals.brakingFraction=1.1,(v,c)=>c.signals.startSpeedMetresPerSecond=.9,
    (v,c)=>c.signals.stepAlternations=60,(v,c)=>c.reasons=['instructions'],(v,c)=>c.signals.supportStatus='sparse'])
    assert.equal(run(bad),undefined);
});

test('target rig diagnostics distinguish native reload, hand and ankle offsets, missing support, and support-relative drift',()=>{
  const m={schema:'ruyi.motion.rig-comparison.v1',framesChecked:60,nativePositionMaxMetres:1e-6,nativePeakFrame:4,
    wristOffsetP95Metres:.04,wristOffsetMaxMetres:.05,wristPeakFrame:54,wristPeakSide:'left',
    ankleOffsetP95Metres:.024,ankleOffsetMaxMetres:.028,anklePeakFrame:52,anklePeakSide:'right',
    supportFrames:16,supportRuns:1,supportHeightP95Metres:.002,supportHeightMaxMetres:.003,
    supportPeakFrame:52,supportPeakJoint:'left-foot',scaledSourceDriftMetres:.007,targetDriftMetres:.01,
    driftPeakFrame:51,driftPeakJoint:'left-toes',driftWindow:[42,58]};
  const check=(x={},mode='travel')=>app.RuyiMotionAssessment.rigComparison({...m,...x},60,mode);
  assert.deepEqual(check({instructions:'ignored'}),m);
  for (const bad of [{nativePositionMaxMetres:.004},{wristPeakFrame:60},{anklePeakSide:'upper'},
    {framesChecked:55},{supportHeightP95Metres:.009},{driftWindow:[42,51]},{supportRuns:0},{supportFrames:0},
    {driftPeakJoint:'root'},{driftPeakFrame:null},{scaledSourceDriftMetres:-1}]) assert.equal(check(bad),undefined);
  assert.equal(check({},'inPlace'),undefined);
  const noDrift={scaledSourceDriftMetres:null,targetDriftMetres:null,driftPeakFrame:null,driftPeakJoint:null,driftWindow:null};
  assert.equal(check(noDrift,'inPlace').targetDriftMetres,null);
  assert.equal(check({...noDrift,supportRuns:0,supportFrames:0,supportHeightP95Metres:null,supportHeightMaxMetres:null,
    supportPeakFrame:null,supportPeakJoint:null}).targetDriftMetres,null);
  const lock={schema:'ruyi.motion.foot-lock.v1',status:'applied',reason:'improved',adjustedFrames:10,
    adjustedRuns:1,maxCorrectionMetres:.01,maxRotationDegrees:1.4,beforeDriftMetres:.02,afterDriftMetres:.01};
  const verify=(more={},mode='travel')=>app.RuyiMotionAssessment.footLock({...lock,...more},{rootMotion:mode,comparison:m});
  assert.deepEqual(verify(),lock);
  for (const bad of [{adjustedRuns:2},{adjustedFrames:61},{maxRotationDegrees:5.1},{maxCorrectionMetres:.031},
    {beforeDriftMetres:.01},{afterDriftMetres:.003},{status:'skipped'},{reason:'unreachable'}])
    assert.equal(verify(bad),undefined);
  assert.equal(verify({},'inPlace'),undefined);
  const cycle={schema:'ruyi.motion.target-cycle.v1',status:'applied',reason:'improved',adjustedTracks:2,
    maxCorrectionDegrees:.005,periodFrames:59,beforeAngularVelocityGapDegreesPerSecond:.33,
    afterAngularVelocityGapDegreesPerSecond:.0004,nativeBoundaryErrorDegrees:.00001};
  const close=(fields={},rig={})=>app.RuyiMotionAssessment.cycleClosure({...cycle,...fields},{comparison:m,...rig});
  assert.deepEqual(close({localPath:'ignore'}),cycle);
  for (const bad of [{periodFrames:60},{periodFrames:57},{adjustedTracks:0},{adjustedTracks:7},
    {maxCorrectionDegrees:.011},{maxCorrectionDegrees:'0'},{beforeAngularVelocityGapDegreesPerSecond:.03},
    {afterAngularVelocityGapDegreesPerSecond:.06},{nativeBoundaryErrorDegrees:.002},{reason:'not_motion_loop'},
    {reason:'quality_guard'},{reason:'anything'},{status:'rejected'}]) assert.equal(close(bad),undefined);
  assert.equal(close({},{footLock:lock}),undefined);
  assert.equal(close({},{comparison:undefined}),undefined);
  const skipped={status:'skipped',reason:'already_closed',adjustedTracks:0,maxCorrectionDegrees:0,
    beforeAngularVelocityGapDegreesPerSecond:.01};
  assert.deepEqual(close(skipped),{...cycle,...skipped});
  assert.equal(close({...skipped,afterAngularVelocityGapDegreesPerSecond:.051}),undefined);
  const absent={...skipped,reason:'not_motion_loop',periodFrames:null,nativeBoundaryErrorDegrees:null,
    beforeAngularVelocityGapDegreesPerSecond:null,afterAngularVelocityGapDegreesPerSecond:null};
  assert.deepEqual(close(absent),{...cycle,...absent});
  assert.equal(close({...absent,periodFrames:59}),undefined);
  assert.equal(close({...absent,reason:'source_not_closed',status:'rejected'}).reason,'source_not_closed');
});

test('a generation route is a cue until an actual root check is requested, and equivalent clocks share the budget',()=>controlled(async(c,sent)=>{
  const points=[{frame:0,x:0,z:0},{frame:59,x:0,z:2}];
  const route={rootPath:points,pathToleranceMetres:.05};
  const trajectoryXZ={points,mode:'keys',toleranceMetres:.05};
  const simple=await getBrief(route,c);
  assert.equal(simple.stage,'generate');
  assert.equal(simple.briefId,(await getBrief({criteria:{trajectoryXZ}},c)).briefId);
  const guidance=await getBrief({rootPath:points},c);
  assert.notEqual(guidance.briefId,simple.briefId);
  assert.match(guidance.guidance.join(' '),/pathToleranceMetres/);
  assert.notEqual(simple.briefId,(await getBrief({...route,pathMode:'linear'},c)).briefId);
  assert((await getBrief({...route,criteria:{displacementMinMetres:3}},c)).reasons.includes('intent_conflict'));
  assert((await getBrief({...route,criteria:{pathMaxMetres:1}},c)).reasons.includes('intent_conflict'));
  assert((await getBrief({...route,rootPath:[points[0],{frame:60,x:0,z:2}]},c)).reasons.includes('window_outside_motion'));
  for (const bad of [{pathToleranceMetres:.01},{rootPath:points,pathMode:'linear'},{...route,pathMode:'cubic'},
    {...route,criteria:{trajectoryXZ:{...trajectoryXZ,toleranceMetres:.005}}},
    {criteria:{trajectoryXZ:{...trajectoryXZ,points:[]}}},{criteria:{trajectoryXZ:{...trajectoryXZ,points:points.slice().reverse()}}}])
    assert.equal((await getBrief(bad,c)).ok,false);
  assert.equal(sent.length,0);
  const a=complete(sha('route-scope').slice(0,32));
  Object.assign(a.rlink.artifacts[0],{fidelity:'generated',skeleton:'somaskel77'});
  const m=(await status(a,c)).rlink.artifacts[0];
  const review=await getBrief({...route,refs:[m.ref]},c);
  await runner(review,c);
  assert.deepEqual(sent.at(-1).args.criteria.trajectoryXZ,trajectoryXZ);
  // This synthetic old response has no trajectory evidence.
  assert.equal((await getBrief({id:review.briefId},c)).stage,'stop');
}));

test('route preflight checks intermediate speed limits before dispatch and preserves feasible backward motion',()=>controlled(async(c,sent)=>{
  const points=[{frame:5,x:0,z:0},{frame:6,x:0,z:.15},{frame:7,x:0,z:.3}];
  const request={rootPath:points,pathToleranceMetres:.1,limits:{maxRootStepMetres:.04}};
  // Adjacent tolerance disks overlap, but the first and last are 10cm apart.
  const failed=await getBrief(request,c);
  assert.equal(failed.stage,'blocked');
  assert(failed.reasons.includes('route_step_conflict'));
  assert.equal((await getBrief({...request,limits:{maxRootStepMetres:.05}},c)).stage,'generate');
  assert.equal((await getBrief({rootPath:points,limits:request.limits},c)).stage,'generate');
  const backward={activity:'walk',criteria:{forwardMaxFraction:-.7},returnNext:true};
  const allowed=await getBrief(backward,c);
  assert.equal(allowed.stage,'generate');
  assert.match(allowed.next.arguments.segments[0].text,/\bbackward\b/);
  assert.doesNotMatch(allowed.next.arguments.segments[0].text,/\bforward\b/);
  const soft={biomechanics:{limits:[{metric:'trunkLean',kind:'soft',maxDegrees:-2}]}};
  assert.equal((await getBrief(soft,c)).stage,'generate');
  for (const criteria of [{forwardMaxFraction:-1.001},{forwardMinFraction:1.1},{forwardMinFraction:0,forwardMaxFraction:-.1}])
    assert.equal((await getBrief({criteria},c)).ok,false);
  assert.equal(sent.length,0);
}));

test('a refused or interrupted submission leaves no phantom submitting job', async()=>{
  const tool = client.tools.find(t=>t.name==='kimodo_generate');
  tool.inputSchema = {type:'object',properties:{idempotencyKey:{type:'string'},expectedSources:{type:'object'}}};
  const submit = (idempotencyKey, context) => link.call(client,{serverId,toolName:'kimodo_generate'},{segments:[],idempotencyKey},context);
  const anticipated = key => sha(schema + '/motion/' + key).slice(0,32);
  try {
    const before = calls.length;
    const [revokedKey, abortedKey, lateKey] = [1,2,3].map(() => crypto.randomBytes(16).toString('hex'));
    const session = {...ctx.session};
    const revoked = await submit(revokedKey,{...ctx,session,recheck:async()=>{session.mcpServers=[];}});
    assert.equal(revoked.ok,false);
    assert.match(revoked.error,/Nothing was sent/);
    const early = new AbortController(); early.abort('user_steer');
    await assert.rejects(submit(abortedKey,{...ctx,signal:early.signal}));
    // The abort lands while the write-ahead receipt is being written.
    const late = new AbortController();
    await stubbed('rename', (rename, from, to) => {
      if (!late.signal.aborted && String(to).endsWith('.json')) late.abort('user_steer');
      return rename(from, to);
    }, () => assert.rejects(submit(lateKey,{...ctx,signal:late.signal})));
    assert.equal(calls.length,before,'no submission reached the engine');
    const list = await link.inspect({action:'list',profile:'motion'},ctx,config);
    const states = Object.fromEntries(list.items.filter(i=>[revokedKey,abortedKey,lateKey].map(anticipated).includes(i.jobId)).map(i=>[i.jobId,i.state]));
    assert.deepEqual(states,{[anticipated(lateKey)]:'not_submitted'});
  } finally { delete tool.inputSchema; }
});

for (const how of ['revoked','throws']) test('a brief step paid for but never sent closes instead of waiting for its job: '+how,()=>controlled(async(c,sent)=>{
  const plan=await getBrief({activity:'walk'},c);
  assert.equal(plan.stage,'generate');
  const claims=()=>{ try { return fs.readdirSync(storeOf(c.workingDir)).filter(n=>n.startsWith('brief-')).length; } catch { return 0; } };
  const known=claims(), session={...c.session};
  let lost=false;
  const result=await runner(plan,{...c,session,recheck:async()=>{
    if (claims()===known) return;
    lost=true;
    if (how==='throws') throw Error('grant gone');
    session.mcpServers=[];
  }}).catch(error=>({error:error.message}));
  assert(lost,'the grant goes after the step was reserved');
  assert.match(result.error,how==='throws'?/grant gone/:/Nothing was sent/);
  assert.equal(sent.length,0);
  const after=await getBrief({id:plan.briefId},c);
  assert.equal(after.stage,'stop',JSON.stringify(after));
  assert.equal(after.last.state,'not_submitted');
}));

test('one damaged receipt or head is skipped and kept for hygiene, never disabling the project', async()=>{
  const good = await status(complete('9'.repeat(32)));
  const store = storeOf(project);
  const bad = path.join(store, 'e1'.repeat(16) + '.json');
  fs.writeFileSync(bad, '{"schema":"ruyi.hyperlink.v1","run":');
  const alias = path.join(store, 'e2'.repeat(16) + '.json');
  fs.linkSync(path.join(store, good.rlink.run + '.json'), alias);
  try {
    const list = await link.inspect({action:'list'},ctx,config);
    assert.equal(list.ok,true,JSON.stringify(list));
    assert.equal(list.unreadable,3,'bad JSON and both names of a hard link are skipped');
    assert.equal(fs.readFileSync(bad + '.corrupt','utf8'),'{"schema":"ruyi.hyperlink.v1","run":');
    assert.ok(!fs.existsSync(alias + '.corrupt'),'links are never copied');
    fs.unlinkSync(alias);
    const graph = await link.inspect({action:'graph',run:good.rlink.run},ctx,config);
    assert.equal(graph.ok,true,JSON.stringify(graph));
    assert.equal(graph.unreadable,1);
    // A rewritten run replaces its damaged receipt instead of failing forever.
    fs.writeFileSync(path.join(store, good.rlink.run + '.json'), 'not json');
    assert.equal((await link.inspect({action:'inspect',run:good.rlink.run},ctx,config)).code,'rlink.not_found');
    assert.equal((await status(complete('9'.repeat(32)))).ok,true);
    assert.equal((await link.inspect({action:'inspect',run:good.rlink.run},ctx,config)).ok,true);
  } finally {
    for (const file of [bad, bad + '.corrupt', alias, path.join(store, good.rlink.run + '.json.corrupt')]) fs.rmSync(file,{force:true});
  }
});

test('selection waits for active publication on just its own track before checking revision and scope', async()=>{
  const { rlink: motion } = await status(complete('ca'.repeat(16)));
  const file = path.join(project, 'concurrent.mp4');
  fs.writeFileSync(file, 'fixture');
  const { rlink: asset } = await link.asset(file, ctx, config);
  const track = 'publish-race';
  const dest = path.join(storeOf(project), 'track-' + sha(track) + '-1.json');
  const claimed = Promise.withResolvers(), proceed = Promise.withResolvers();
  await stubbed('rename', async (rename, from, to) => {
    if (to === dest) { claimed.resolve(); await proceed.promise; }
    return rename(from, to);
  }, async () => {
    const first = link.inspect({ track, run:motion.run, digest:motion.digest, expectedRevision:0 }, ctx, config, true);
    await Promise.race([claimed.promise, first.then(() => assert.fail('publication never paused'))]);
    const graph = link.inspect({ action:'graph', run:motion.run }, ctx, config);
    const read = link.inspect({ action:'selected', track }, denied, config);
    const second = link.inspect({ track, run:asset.run, digest:asset.digest, expectedRevision:1 }, denied, config, true);
    try {
      const other = await link.inspect({ track:'independent', run:asset.run, digest:asset.digest, expectedRevision:0 }, denied, config, true);
      assert.equal(other.revision, 1);
    } finally { proceed.resolve(); }
    assert.equal((await first).revision, 1);
    assert.ok((await graph).edges.some(e => e.kind === 'selected' && e.from === motion.run));
    assert.equal((await read).code, 'rlink.not_found');
    assert.equal((await second).code, 'rlink.not_found');
    assert.equal((await link.inspect({ action:'selected', track }, ctx, config)).revision, 1);
  });
});

test('selection heads publish without hard links, never report an unpublished head and skip damaged ones', async()=>{
  const valid = await status(complete('ab'.repeat(16)));
  const store = storeOf(project), head = n => path.join(store, 'track-' + sha('publish') + '-' + n + '.json');
  const select = expectedRevision => link.inspect({track:'publish',expectedRevision,run:valid.rlink.run,digest:valid.rlink.digest},ctx,config,true);
  const selected = revision => link.inspect({action:'selected',track:'publish',...(revision ? {revision} : {})},ctx,config);
  // A staging file that cannot be removed (scanner handle, crash) must not leave a second link to the head.
  const first = await stubbed('unlink', (unlink, file) => String(file).endsWith('.tmp')
    ? Promise.reject(Object.assign(Error('busy'),{code:'EBUSY'})) : unlink(file), () => select(0));
  assert.equal(first.revision,1,JSON.stringify(first));
  assert.equal(fs.lstatSync(head(1)).nlink,1);
  assert.deepEqual(fs.readdirSync(store).filter(n=>n.endsWith('.tmp')),[]);
  assert.equal((await selected()).revision,1);
  // Publication fails: not ok, and the exclusive claim is withdrawn.
  const failed = await stubbed('rename', (rename, from, to) => String(to).startsWith(head(2))
    ? Promise.reject(Object.assign(Error('io'),{code:'EIO'})) : rename(from, to), () => select(1));
  assert.equal(failed.code,'rlink.unpublished');
  assert.ok(!fs.existsSync(head(2)));
  assert.equal((await selected()).revision,1);
  // An interrupted claim blocks only its own revision.
  fs.writeFileSync(head(2), '');
  assert.equal((await selected()).code,'rlink.damaged');
  assert.equal((await select(2)).revision,3);
  assert.equal((await selected()).revision,3);
  assert.equal((await selected(1)).ok,true);
  // Stale crash stages are swept by the next selection, which also heals a pre-release hard-link pair.
  const past = new Date(Date.now() - 3600000);
  const legacy = path.join(store, 'c'.repeat(32) + '.tmp'), stage = head(9) + '.4321.0123abcd.tmp';
  fs.linkSync(head(3), legacy);
  fs.writeFileSync(stage, '{"partial"');
  for (const file of [legacy, stage]) fs.utimesSync(file, past, past);
  assert.equal((await selected()).code,'rlink.damaged');
  assert.equal((await select(3)).revision,4);
  assert.ok(!fs.existsSync(legacy) && !fs.existsSync(stage));
  assert.equal((await selected(3)).ok,true);
});

test('graph and impact fall back past a damaged newest selection head and count it', async()=>{
  const valid = await status(complete('ac'.repeat(16)));
  const store = storeOf(project), head = n => path.join(store, 'track-' + sha('walk') + '-' + n + '.json');
  const select = expectedRevision => link.inspect({track:'walk',expectedRevision,run:valid.rlink.run,digest:valid.rlink.digest},ctx,config,true);
  assert.equal((await select(0)).revision,1);
  const selectedEdge = view => view.edges.find(e=>e.kind==='selected' && e.from===valid.rlink.run && e.to.startsWith('track:'+sha('walk').slice(0,32)+':'));
  const clean = await link.inspect({action:'graph',run:valid.rlink.run},ctx,config);
  assert.equal(selectedEdge(clean)?.to.endsWith(':1'),true,JSON.stringify(clean).slice(0,400));
  assert.equal(clean.unreadable,undefined);
  // A crash between the exclusive claim and its publication leaves an empty newest head.
  fs.writeFileSync(head(2), '');
  try {
    for (const action of ['graph','impact']) {
      const view = await link.inspect({action,run:valid.rlink.run},ctx,config);
      assert.equal(view.ok,true,JSON.stringify(view));
      assert.equal(selectedEdge(view)?.to.endsWith(':1'),true,action+': the readable revision still selects the run');
      assert.equal(view.unreadable,1,action+': the damaged head is reported');
    }
  } finally { fs.rmSync(head(2),{force:true}); }
});

test('an interrupt stops waiting for the engine without aborting its RPC or ending the engine', async()=>{
  const original = client.callTool;
  const id = 'ad'.repeat(16), options = [];
  let release;
  client.callTool = (name, args, timeoutMs, opts) => {
    options.push(opts);
    calls.push({name,args});
    return new Promise(resolve => { release = () => resolve({ok:true,id:args.id||id,state:'running'}); });
  };
  const inFlight = async (input, context, tool='kimodo_status') => {
    const controller = new AbortController(), before = calls.length;
    const pending = link.call(client,{serverId,toolName:tool},input,{...context,signal:controller.signal});
    while (calls.length === before) await new Promise(resolve => setImmediate(resolve));
    controller.abort('user_steer');
    // Bounded: a call that keeps waiting for its RPC after the interrupt fails here instead of hanging.
    const result = await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve({ stillWaiting: true }), 3000))]);
    release();
    await pending.catch(() => {});
    return result;
  };
  try {
    // A resume whose engine-side wait is still running: the job ID comes back for a later resume.
    const resumed = await inFlight({id,wait:15,rlinkWait:120},ctx);
    assert.equal(resumed.code,'rlink.interrupted',JSON.stringify(resumed));
    assert.equal(resumed.id,id);
    assert.equal(resumed.pending,true);
    assert.deepEqual(resumed.rlink.resume,{tool:'kimodo_status',id,rlinkWait:120});
    // A modern submission in flight: its anticipated job may run, so it is pending under that ID.
    const tool = client.tools.find(t=>t.name==='kimodo_generate');
    tool.inputSchema = {type:'object',properties:{idempotencyKey:{type:'string'},expectedSources:{type:'object'}}};
    const key = crypto.randomBytes(16).toString('hex'), anticipated = sha(schema + '/motion/' + key).slice(0,32);
    try {
      const submitted = await inFlight({segments:[],idempotencyKey:key},ctx,'kimodo_generate');
      assert.equal(submitted.code,'rlink.interrupted',JSON.stringify(submitted));
      assert.equal(submitted.id,anticipated);
      assert.equal(submitted.rlink.state,'submitting');
    } finally { delete tool.inputSchema; }
    // Without HyperLink (privacy mode) the plain engine call is equally never aborted.
    const plain = await inFlight({id,wait:15},{...ctx,config:{...config,privacyModeV1:'strict'}});
    assert.equal(plain.code,'rlink.interrupted',JSON.stringify(plain));
    assert.equal(plain.pending,undefined);
    // No engine RPC ever carried the abort signal: aborting it would end the engine process tree.
    assert.equal(options.length,3);
    assert(options.every(o => !o?.signal),'the turn signal never reaches McpClient.callTool');
  } finally { client.callTool = original; }
});

test('case-distinct workspaces keep separate histories; a folded pre-release key is adopted only when unambiguous',
  { skip: process.platform !== 'win32' && 'Windows path semantics' }, async t => {
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:01.500\nx\n';
  const registerIn = async workspace => {
    fs.writeFileSync(path.join(workspace, 'a.vtt'), vtt);
    return link.asset(path.join(workspace, 'a.vtt'), contextFor(workspace), config);
  };
  const total = async workspace => (await link.inspect({action:'list'}, contextFor(workspace), config)).total;
  // Ordinary (case-insensitive) folder: the folded key of a pre-release build is moved to the canonical key.
  const mixed = path.join(root, 'Mixed Case Project');
  fs.mkdirSync(mixed);
  assert.equal((await registerIn(mixed)).ok, true);
  const real = fs.realpathSync.native(mixed), folded = path.join(data, 'hyperlink', sha(real.toLowerCase()));
  fs.renameSync(storeOf(mixed), folded);
  assert.equal(await total(mixed), 1);
  assert.ok(fs.existsSync(storeOf(mixed)) && !fs.existsSync(folded));
  const cs = path.join(root, 'case-sensitive');
  fs.mkdirSync(cs);
  const enabled = spawnSync('fsutil', ['file', 'setCaseSensitiveInfo', cs, 'enable'], { encoding: 'utf8', windowsHide: true });
  if (enabled.status !== 0) { t.skip('per-directory case sensitivity is unavailable here'); return; }
  const upper = path.join(cs, 'App'), lower = path.join(cs, 'app');
  fs.mkdirSync(upper);
  // fsutil ends with 0 even when Windows refuses the change: only the folder itself tells whether it holds.
  if (fs.existsSync(lower)) { t.skip('per-directory case sensitivity is unavailable here'); return; }
  fs.mkdirSync(lower);
  assert.notEqual(fs.realpathSync.native(upper), fs.realpathSync.native(lower));
  assert.equal((await registerIn(upper)).ok, true);
  assert.equal(await total(upper), 1);
  assert.equal(await total(lower), 0, 'another workspace never sees these receipts');
  // A folded key that may mix both histories is adopted by neither spelling.
  fs.renameSync(storeOf(upper), path.join(data, 'hyperlink', sha(fs.realpathSync.native(upper).toLowerCase())));
  fs.rmSync(storeOf(lower), { recursive: true });
  assert.equal(await total(lower), 0);
  assert.equal(await total(upper), 0);
});
