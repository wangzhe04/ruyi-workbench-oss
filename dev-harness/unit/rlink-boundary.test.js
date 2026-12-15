'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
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
  'mcpClientFingerprints','recordNodeContinuation','evaluateNodeToolEvidence','classifyNodeResumeRisk','flushWorkbenchLogs']);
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
  const read = await link.inspect({action:'inspect',run:result.rlink.run},{...ctx,rlinkMotionDenied:true},config);
  assert.equal(read.ok,false);
});

test('an authorized legacy fallback never receives Workbench-only arguments', async()=>{
  const id = '2'.repeat(32);
  const before = calls.length;
  response = {ok:true,id,state:'running'};
  await link.call(client,{serverId, toolName:'kimodo_status'},
    {id,rlinkWait:1,wait:0}, {...ctx,restricted:true});
  assert.deepEqual(calls.slice(before),[{name:'kimodo_status',args:{id,wait:0}}]);
});

test('encryption excludes plaintext persistence and cached reads', async()=>{
  const protectedContext = {...ctx, config:{...config,workDataEncryptionV1:true}};
  const result = await status(complete('3'.repeat(32)),protectedContext);
  assert.equal(result.ok,true);
  assert.equal(result.rlink.recorded,false);
  const lookup = {action:'inspect',run:result.rlink.run};
  assert.equal((await link.inspect(lookup,ctx,config)).ok,false);
  assert.equal((await link.inspect({action:'list'},protectedContext,protectedContext.config)).ok,false);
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
    v => { delete v.rlink.artifacts[0].role; },
    v => { v.rlink.artifacts[0].type = ['motion.clip']; },
    v => { v.rlink.artifacts[0].sha256 = 'bad'; },
    v => { v.rlink.artifacts[0].path = v.files[0] = 'jobs/'+'f'.repeat(32)+'/01/motion.npz'; }
  ]) {
    const value = complete(String(i++).repeat(32));
    change(value);
    assert.equal((await status(value)).ok,false);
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
  await status(complete(base.id,'6'.repeat(64)));
  assert.equal((await query(args)).ok,false);
  const graph=await query({action:'graph',run:hit});
  assert(graph.nodes.some(n=>n.state==='invalid'));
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
  assert.equal(tl.tracks[1].file_read.priorityRanges[0].endMs,1000);
  assert(!JSON.stringify(tl).includes('internal transcript'));
  for(const scope of [{...ctx,workingDir:other},{...ctx,config:{...config,workDataEncryptionV1:true}}])
    assert.equal((await link.inspect(q,scope,scope.config)).ok,false);
});
