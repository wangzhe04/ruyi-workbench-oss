'use strict';
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const root = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const schema = 'ruyi.hyperlink.v1';

test('summary uses localized labels, preserves uncertainty and does not render arbitrary component content', async () => {
  const { hyperlinkSummary } = await import(pathToFileURL(path.join(root,'js/chat-render-primitives.js')).href);
  for (const locale of ['zh-CN','en-US']) {
    const labels = JSON.parse(fs.readFileSync(path.join(root,'locales',locale+'.json'),'utf8'));
    const t = (id,args) => labels[id].replace(/{{(\w+)}}/g,(_,x)=>args[x]);
    const rlink={schema,profile:'motion',state:'done',artifacts:[{role:'master',type:'motion.clip',joints:77,frames:108,
      fidelity:'contains_estimated_pose'}],seams:[{startFrame:48,endExclusive:60}],delivery:'ue_package_only',
      checks:[{name:'seam_sliding',status:'inconclusive'}],untrusted:'<untrusted>'};
    const lines = hyperlinkSummary('toolbox_kimodo__motion_compose',{ok:true,rlink},t);
    assert(lines.includes(labels['hyperlink.package']));
    assert(lines.includes(labels['hyperlink.estimated']));
    assert(lines.includes(labels['hyperlink.contact']));
    assert(lines.some(l=>l.includes('48')&&l.includes('59')));
    assert(!lines.join('').includes('<untrusted>'));
    const revised=hyperlinkSummary('hyperlink',{ok:true,receipt:{...rlink,quality:{passed:true,attempts:[{},{}]},
      replaceRange:{generatedFrames:30,preservedFrames:78}}},t);
    assert(revised.some(s=>s.includes('30')&&s.includes('78')));
    assert(revised.some(s=>s.includes('2')));
    const editor=hyperlinkSummary('toolbox_kimodo__motion_editor_import',{ok:true,rlink:{...rlink,
      delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:85,asset:'<script>'}}},t);
    assert(editor.some(s=>s.includes('85'))&&!editor.join('').includes('<script>'));
    const placed=(placement,characterScale)=>hyperlinkSummary('toolbox_kimodo__motion_editor_import',{ok:true,rlink:{...rlink,checks:[{name:'editor_asset_reload',
      status:'passed'}],delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:85,placement,characterScale}}},t);
    assert(placed({xMetres:1.50000001,zMetres:-.7}).includes(locale==='zh-CN'?'角色站位 · X 1.5 米 · Z -0.7 米':'Actor position · X 1.5 m · Z -0.7 m'));
    const turned=placed({xMetres:0,zMetres:0,yawDegrees:-12.5},1.12).join('|');
    assert(turned.includes(locale==='zh-CN'?'Z 0 米 · 绕 Y 轴转 -12.5°|角色比例 · 标准骨架的 1.12 倍':'Z 0 m · turn -12.5° about Y|Character scale · 1.12 × the reference'),turned);
    const inspect=characterScale=>hyperlinkSummary('toolbox_kimodo__motion_editor_inspect',{ok:true,project:'<b>',characterScale},t);
    assert.deepEqual(inspect(1.12),[t('hl.actorScale',{n:1.12})]);
    for (const size of [.2,9]) assert.deepEqual(inspect(size),[t('hl.actorScale',{n:size})]);
    for (const bad of [undefined,'1.12',0,-1,101]) assert.deepEqual(inspect(bad),[]);
    assert(!placed({xMetres:'<script>',zMetres:0}).some(s=>/角色站位|Actor position/.test(s)));
    const graph=hyperlinkSummary('hyperlink',{ok:true,schema,nodeCount:6,edgeCount:9},t);
    assert(graph[0].includes('6')&&graph[0].includes('9'));
    assert.equal(hyperlinkSummary('unrelated',{ok:true,rlink},t).length,0);
    const keys=hyperlinkSummary('toolbox_kimodo__motion_keyframe',{ok:true,rlink:{...rlink,operation:'motion_keyframe',delivery:'targets_unmet'}},t);
    assert(keys.some(l=>l.includes('108')) && keys.includes(labels['hl.targetsUnmet']));
    const far=hyperlinkSummary('toolbox_kimodo__motion_keyframe',{ok:true,rlink:{...rlink,operation:'motion_keyframe',delivery:'clearance_unmet',
      checks:[{name:'body_clearance',status:'failed'},{name:'limb_reach',status:'failed'}]}},t);
    for (const key of ['hl.clearanceUnmet','hl.reachUnmet']) assert(labels[key] && far.includes(labels[key]));
    assert.equal(labels['hl.motion_keyframe'],locale==='zh-CN'?'关键姿态':'Key poses');
    const file=hyperlinkSummary('toolbox_kimodo__motion_asset_import',{ok:true,rlink:{...rlink,operation:'motion_asset_import'}},t);
    assert(file.some(l=>l.includes('108')));
    for (const name of ['inspect','import','ue']) assert(labels['hl.motion_asset_'+name],name);
    assert.equal(hyperlinkSummary('audio_transcribe',{ok:true,rlink:{schema,profile:'asr',timeline:{precision:'unavailable'}}},t)[0],labels['hyperlink.noTiming']);
  }
});
test('planning tools read only as part of the registered engine, never by their name',()=>{
  const {bridgedToolTier,buildBridgedCatalog,planDiscoveryToolBatchAllowed}=
    loadServerInternals(['bridgedToolTier','buildBridgedCatalog','planDiscoveryToolBatchAllowed']);
  for (const [entry,expected] of [[{id:'toolbox-kimodo',_toolbox:'kimodo'},['motion_plan','motion_guide']],
      [{id:'toolbox-kimodo'},[]],[{id:'robot'},[]],[{id:'toolbox-other',_toolbox:'other'},[]]]) {
    const {route}=buildBridgedCatalog([entry],[{entry,list:['motion_plan','motion_guide','motion_keyframe'].map(name=>({name}))}]);
    assert.deepEqual(Object.keys(route).filter(name=>planDiscoveryToolBatchAllowed([{name,rawArgs:'{}'}],route,{}))
      .map(n=>route[n].toolName),expected,JSON.stringify(entry));
  }
  for (const name of ['motion_plan','motion_guide','motion_keyframe'])
    assert.equal(bridgedToolTier(name,{},{}),bridgedToolTier('kimodo_info',{},{}),name);
});
test('every motion job that the workbench waits for leaves the workspace free',()=>{
  const {buildBridgedCatalog,inferToolResources}=loadServerInternals(['buildBridgedCatalog','inferToolResources']);
  const entry={id:'toolbox-kimodo',_toolbox:'kimodo'};
  const jobs=['kimodo_generate','kimodo_convert','kimodo_review','kimodo_score','motion_compose','motion_analyze','motion_audition',
    'motion_loop','motion_keyframe','motion_follow','motion_asset_inspect','motion_asset_import','motion_asset_ue','motion_editor_import','motion_editor_playback'];
  const {tools,route}=buildBridgedCatalog([entry],[{entry,list:[...jobs,'kimodo_status','motion_new_tool'].map(name=>({name}))}]);
  // A tool with rlinkWait is one that a caller may hold open for minutes.
  const waited=tools.filter(t=>t.function.parameters.properties.rlinkWait).map(t=>route[t.function.name].toolName);
  assert.deepEqual(waited.sort(),[...jobs,'kimodo_status'].sort());
  for (const toolName of waited) {
    const held=inferToolResources('toolbox_kimodo__'+toolName,{project:'game_a',rlinkWait:120},{toolName,serverId:entry.id},process.cwd(),'exec');
    assert.deepEqual(held.filter(r=>r.type==='workspace').map(r=>r.label),[],toolName);
  }
});
test('local compute admission never adds a file, workspace or lifetime lease', () => {
  const {inferToolResources,agentResourcesConflict,workflowNodeResourceSpecs}=loadServerInternals(['inferToolResources','agentResourcesConflict','workflowNodeResourceSpecs']);
  assert.deepEqual(workflowNodeResourceSpecs({resources:['toolbox-compute']},process.cwd()),[]);
  for (const asrProviderId of ['toolbox-asr-shim','other'])
    assert.deepEqual(inferToolResources('audio_transcribe',{path:'a.wav'},null,process.cwd(),'exec',{asrProviderId}).map(r=>r.type),['file']);
  // A HyperLink wait (rlinkWait up to 300 s) must never hold the workspace: siblings keep reading and writing.
  const cwd=process.cwd(), id='a'.repeat(32);
  const specs=(toolName,args,serverId='toolbox-kimodo')=>inferToolResources(serverId.replace(/-/g,'_')+'__'+toolName,args,{toolName,serverId},cwd,'exec');
  const labels=list=>list.map(s=>s.mode+':'+s.label);
  for (const toolName of ['kimodo_status','kimodo_cancel','kimodo_info','motion_plan','motion_guide']) assert.deepEqual(specs(toolName,{id,rlinkWait:120}),[],toolName);
  // The same name on another server is not the engine's planner.
  assert.notDeepEqual(specs('motion_plan',{},'robot'),[]);
  for (const toolName of ['kimodo_generate','kimodo_convert','kimodo_review','kimodo_score','motion_compose','motion_loop','motion_keyframe','motion_follow',
    'motion_asset_inspect','motion_asset_import','motion_asset_ue'])
    assert.deepEqual(specs(toolName,{rlinkWait:120}),[],toolName);
  const editor=specs('motion_editor_import',{project:'game_a',source:'jobs/'+id+'/motion.npz'});
  // The component orders imports into one project. Two sessions may wait for it at once.
  assert.deepEqual(editor,[]);
  assert.deepEqual(specs('motion_editor_inspect',{project:'game_a'}),[]);
  assert.deepEqual(specs('motion_editor_inspect',{}),[]);
  const sibling=[...inferToolResources('file_read',{path:'notes.txt'},null,cwd,'read'),...inferToolResources('file_write',{path:'notes.txt'},null,cwd,'edit'),
    ...inferToolResources('powershell_run',{command:'node x.js'},null,cwd,'exec')];   // `dir` only looks and reserves nothing (02g)
  assert(sibling.length>=3);
  for (const held of [...editor,...specs('kimodo_generate',{})]) assert(!sibling.some(s=>agentResourcesConflict(held,s)),held.label);
  // Unknown Motion Engine tools, an unscoped import and other servers keep the fail-closed workspace lease.
  const workspace=list=>list.some(s=>s.type==='workspace' && s.mode==='write');
  assert(workspace(specs('kimodo_future',{})));
  assert(workspace(specs('motion_editor_import',{project:'../x'})));
  assert(workspace(specs('kimodo_status',{id},'other-server')));
});
test('HyperLink resumes poll like wait primitives only when they waited, and pending jobs resume by ID', () => {
  const {loopAbortExempt,loopRlinkResume,loopRlinkWaited,recordNodeContinuation,evaluateNodeToolEvidence,rlinkPendingJobIds,rlinkStepMark}=loadServerInternals(
    ['loopAbortExempt','loopRlinkResume','loopRlinkWaited','recordNodeContinuation','evaluateNodeToolEvidence','rlinkPendingJobIds','rlinkStepMark']);
  const id='b'.repeat(32), resume={id,rlinkWait:120};
  // A resume is a candidate by its arguments, in bridged and proxied form (object or raw JSON)...
  assert.equal(loopRlinkResume('kimodo_status',resume),true);
  assert.equal(loopRlinkResume('kimodo_status',JSON.stringify(resume)),true);
  assert.equal(loopRlinkResume('tool_invoke_exec',{name:'toolbox_kimodo__kimodo_status',arguments:resume}),true);
  assert.equal(loopRlinkResume('tool_invoke_exec',JSON.stringify({name:'toolbox_kimodo__kimodo_status',arguments:JSON.stringify(resume)})),true);
  for (const [name,args] of [['kimodo_status',{id}],['kimodo_status',{id,rlinkWait:0}],['kimodo_generate',{rlinkWait:120}],
    ['tool_invoke_exec',{name:'toolbox_kimodo__kimodo_generate',arguments:{rlinkWait:120}}],['file_write',{path:'a.txt'}]])
    assert.equal(loopRlinkResume(name,args),false,name+JSON.stringify(args));
  // ...but never exempt by its arguments alone: privacy mode, HyperLink off for the context or a terminal job
  // return at once, and those identical calls still count toward the abort.
  assert.equal(loopAbortExempt('kimodo_status',resume),false);
  assert.equal(loopAbortExempt('tool_invoke_exec',{name:'toolbox_kimodo__kimodo_status',arguments:resume}),false);
  assert.equal(loopAbortExempt('tool_invoke_exec',{name:'shell_poll',arguments:{}}),true);
  assert.equal(loopAbortExempt('wait_agents',{}),true);
  // Only a result still pending on its in-call wait budget lifts the count.
  const waited={ok:true,id,state:'running',pending:true,rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',state:'running',reason:'wait_budget'}};
  assert.equal(loopRlinkWaited(waited),true);
  for (const result of [{ok:true,id,state:'running'},{...waited,rlink:{...waited.rlink,reason:'interrupted'}},
    {...waited,rlink:{...waited.rlink,reason:'status_unavailable'}},{ok:true,id,state:'done',rlink:{schema:'ruyi.hyperlink.v1',state:'done'}},
    {ok:false,code:'rlink.disabled'},{...waited,rlink:{...waited.rlink,schema:'other'}},null])
    assert.equal(loopRlinkWaited(result),false,JSON.stringify(result));
  const node={attempts:1,minSuccessfulToolCalls:1};
  const pending={ok:true,id,state:'running',pending:true,hint:'Job accepted, not delivered. Resume by ID. Do not resubmit.',
    rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',state:'running',reason:'wait_budget'}};
  recordNodeContinuation(node,{type:'tool_use',name:'tool_invoke_exec',id:'c1',input:{name:'toolbox_kimodo__kimodo_generate',arguments:{}}});
  recordNodeContinuation(node,{type:'tool_result',id:'c1',content:pending,isError:false});
  const step=node.continuation.steps[0];
  assert.equal(step.pending,true);
  assert.equal(step.jobId,id);
  assert.notEqual(step.ok,false,'a running job is not a failed step');
  assert.equal(evaluateNodeToolEvidence(node).ok,false,'nor completed evidence');
  assert.match(rlinkStepMark(step),new RegExp(id));
  assert.doesNotMatch(rlinkStepMark(step),/失败/);
  assert.equal(rlinkStepMark({ok:false}),' [失败]');
  assert.deepEqual(rlinkPendingJobIds(node),[id]);
  // Carried into a retry, then settled once a later step reports the same job.
  node.rlinkPendingJobs=rlinkPendingJobIds(node);
  node.attempts=2;
  recordNodeContinuation(node,{type:'tool_use',name:'toolbox_kimodo__kimodo_status',id:'c2',input:resume});
  assert.deepEqual(rlinkPendingJobIds(node),[id]);
  recordNodeContinuation(node,{type:'tool_result',id:'c2',content:{ok:true,id,state:'done',rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',state:'done'}}});
  assert.deepEqual(rlinkPendingJobIds(node),[]);
  assert.equal(evaluateNodeToolEvidence(node).ok,true);
  // An interrupt while the engine was accepting a job is reported as ok:false, yet the job may run:
  // it stays pending under its ID, while an ordinary failure with an ID is settled as failed.
  const other='c'.repeat(32), cut={attempts:1};
  recordNodeContinuation(cut,{type:'tool_use',name:'toolbox_kimodo__kimodo_generate',id:'d1',input:{}});
  recordNodeContinuation(cut,{type:'tool_result',id:'d1',isError:true,content:{ok:false,code:'rlink.interrupted',id:other,pending:true,
    rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',jobId:other,state:'submitting',reason:'interrupted',resume:{tool:'kimodo_status',id:other,rlinkWait:120}}}});
  assert.equal(cut.continuation.steps[0].pending,true);
  assert.deepEqual(rlinkPendingJobIds(cut),[other]);
  recordNodeContinuation(cut,{type:'tool_use',name:'toolbox_kimodo__kimodo_status',id:'d2',input:{id:other}});
  recordNodeContinuation(cut,{type:'tool_result',id:'d2',isError:true,content:{ok:false,code:'rlink.invalid',id:other,pending:true,
    rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',state:'invalid'}}});
  assert.equal(cut.continuation.steps[1].ok,false);
  assert.deepEqual(rlinkPendingJobIds(cut),[]);
});
