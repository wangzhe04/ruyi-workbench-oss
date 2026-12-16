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
    const graph=hyperlinkSummary('hyperlink',{ok:true,schema,nodeCount:6,edgeCount:9},t);
    assert(graph[0].includes('6')&&graph[0].includes('9'));
    assert.equal(hyperlinkSummary('unrelated',{ok:true,rlink},t).length,0);
    assert.equal(hyperlinkSummary('audio_transcribe',{ok:true,rlink:{schema,profile:'asr',timeline:{precision:'unavailable'}}},t)[0],labels['hyperlink.noTiming']);
  }
});
test('local compute is shared between heavy operations, never blocks status or cancel', () => {
  const {inferToolResources,agentResourcesConflict}=loadServerInternals(['inferToolResources','agentResourcesConflict']);
  const has=(name,bridge,config)=>inferToolResources(name,{},bridge,process.cwd(),'exec',config).some(s=>s.key==='toolbox-compute');
  const motion=toolName=>has('toolbox_kimodo__'+toolName,{toolName,serverId:'toolbox-kimodo'});
  assert(motion('kimodo_generate') && motion('motion_compose'));
  assert(!motion('kimodo_cancel') && !motion('kimodo_status'));
  assert(has('audio_transcribe',null,{asrProviderId:'toolbox-asr-shim'}));
  assert(!has('audio_transcribe',null,{asrProviderId:'other'}));
  // A HyperLink wait (rlinkWait up to 300 s) must never hold the workspace: siblings keep reading and writing.
  const cwd=process.cwd(), id='a'.repeat(32);
  const specs=(toolName,args,serverId='toolbox-kimodo')=>inferToolResources(serverId.replace(/-/g,'_')+'__'+toolName,args,{toolName,serverId},cwd,'exec');
  const labels=list=>list.map(s=>s.mode+':'+s.label);
  for (const toolName of ['kimodo_status','kimodo_cancel','kimodo_info']) assert.deepEqual(specs(toolName,{id,rlinkWait:120}),[],toolName);
  for (const toolName of ['kimodo_generate','kimodo_convert','kimodo_review','kimodo_score','motion_compose'])
    assert.deepEqual(labels(specs(toolName,{rlinkWait:120})),['write:toolbox-compute'],toolName);
  const editor=specs('motion_editor_import',{project:'game_a',source:'jobs/'+id+'/motion.npz'});
  assert.deepEqual(labels(editor),['write:toolbox-editor:game_a']);
  assert.deepEqual(labels(specs('motion_editor_inspect',{project:'game_a'})),['read:toolbox-editor:game_a']);
  assert.deepEqual(specs('motion_editor_inspect',{}),[]);
  const sibling=[...inferToolResources('file_read',{path:'notes.txt'},null,cwd,'read'),...inferToolResources('file_write',{path:'notes.txt'},null,cwd,'edit'),
    ...inferToolResources('powershell_run',{command:'dir'},null,cwd,'exec')];
  assert(sibling.length>=3);
  for (const held of [...editor,...specs('kimodo_generate',{})]) assert(!sibling.some(s=>agentResourcesConflict(held,s)),held.label);
  assert(agentResourcesConflict(editor[0],specs('motion_editor_import',{project:'game_a'})[0]));
  assert(agentResourcesConflict(editor[0],specs('motion_editor_inspect',{project:'game_a'})[0]));
  assert(!agentResourcesConflict(editor[0],specs('motion_editor_import',{project:'game_b'})[0]));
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
