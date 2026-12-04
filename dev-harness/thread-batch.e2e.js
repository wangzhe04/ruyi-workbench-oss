'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { setTimeout: pause } = require('node:timers/promises');
const {createRunner} = require('./lib/harness');
const {releaseEnvironment} = require('./lib/release-checks');
const {killOwnTree} = require('./lib/kill-own-tree');
const {startFakeProvider,textFrames,toolCallFrames} = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port');
const t=createRunner('THREAD BATCH');

async function main(){
  const tmp=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(tmp,'ruyi-thread-actions-'));
  const data=path.join(root,'data'),workspace=path.join(root,'workspace'),elsewhere=path.join(root,'elsewhere');
  const app=process.env.RUYI_TEST_SERVER_JS || path.resolve(__dirname,'../ruyi-workbench/app/server.js');
  let server,provider,payload,releaseBusy,notifyBusy,phase='start';
  const offered = new Set();
  const busyStarted=new Promise(resolve=>{notifyBusy=resolve;});
  const busyReply=new Promise(resolve=>{releaseBusy=resolve;});
  try{
    for(const directory of [data,workspace,elsewhere])fs.mkdirSync(directory);
    provider=await startFakeProvider({handler:async req=>{
      const last=req.messages.at(-1);
      if(last.role==='tool')return textFrames('Reviewed the action proposal.');
      const user=[...req.messages].reverse().find(row=>row.role==='user'),message=JSON.stringify(user?.content);
      for(const tool of req.tools)offered.add(tool.function?.name);
      if(phase==='busy'&&message?.includes('KEEP_THREAD_BUSY')){notifyBusy();await busyReply;return textFrames('Done.');}
      if(phase==='agent'&&message?.includes('PROPOSE_SELECTED'))return toolCallFrames('threads_batch_propose',{items:payload},'selected-action');
      if(phase==='steward'&&message?.includes('STEWARD_SELECTED'))return toolCallFrames('steward_threads_batch_propose',{items:payload},'steward-action');
      return textFrames('Ready.');
    }});
    fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({configSchema:14,defaultWorkspace:workspace,workspaces:[{path:workspace}],
      stewardEnabledV1:true,stewardWorkspaceRoot:workspace,stewardPollMs:120000,permissionMode:'bypass',toolLoadingMode:'full',autoImportClaudeCodeMcp:false,
      providers:[{id:'fake',type:'openai-compat',label:'Fake',baseUrl:provider.url,apiKey:'synthetic',model:'fixture'}],activeProvider:'fake'}));
    const port=await getFreePort(),base='http://127.0.0.1:'+port;
    server=cp.spawn(process.execPath,[app,'serve','--port',String(port)],{windowsHide:true,stdio:'ignore',
      env:{...releaseEnvironment(path.join(root,'home'),data),RUYI_DISABLE_SEMANTIC:'1'}});
    let token;
    for(let i=0;i<180&&!token;i++){try{token=(await(await fetch(base+'/')).text()).match(/name="wcw-token"\s+content="([a-f0-9]+)"/)?.[1];}catch{}if(!token)await pause(100);}
    assert.ok(token);
    const request=(route,body,method='POST',auth=true)=>fetch(base+route,{method,headers:{'content-type':'application/json',...(auth?{'x-wcw-token':token}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});
    const create=async(title,cwd=workspace)=>(await(await request('/api/sessions',{title,cwd})).json()).session.id;
    const batch=async(body,auth=true)=>{const r=await request('/api/session/thread-batch',body,'POST',auth);return {status:r.status,...await r.json()};};
    const get=async id=>(await(await request('/api/sessions/'+id,null,'GET')).json()).session;
    const chat=(id,message)=>request('/api/chat/stream',{sessionId:id,message,cwd:workspace}).then(r=>r.text());
    const source=await create('Owner'),first=await create('Rename'),second=await create('Delete'),changed=await create('Changed'),busy=await create('Busy'),
      untouched=await create('Leave alone'),foreign=await create('Outside',elsewhere);
    const items=[{action:'rename',sessionId:first,title:'Picked name'},{action:'delete',sessionId:second},{action:'delete',sessionId:changed},
      {action:'delete',sessionId:busy},{action:'delete',sessionId:untouched}];
    assert.equal((await batch({operation:'pending'},false)).status,403);
    for(const id of [foreign,'missing-id',source]){
      const failed=await batch({operation:'prepare',sourceId:source,items:[{action:'delete',sessionId:id}]});assert.equal(failed.ok,false);
    }
    t.ok(true,'token, selected workspace, missing targets and proposing source are verified');
    phase='agent';payload=items;const turn=await chat(source,'PROPOSE_SELECTED');
    const plans=(await batch({operation:'pending'})).plans;
    const plan=plans.find(p=>p.origin==='agent'&&p.sourceId===source);assert.ok(plan,turn.slice(-1800));
    assert.equal(plan.items.length,5);assert.equal((await get(first)).title,'Rename');assert.equal((await get(second)).id,second);
    assert.equal((await batch({operation:'confirm',id:plan.id,selected:[first]})).ok,false);
    assert.equal((await batch({operation:'confirm',id:plan.id,selected:[first,foreign],confirm:true})).ok,false);
    t.ok(true,'ordinary agent proposes persisted thread IDs without changing data; confirmation cannot expand selection');
    await request('/api/sessions/'+changed,{title:'Newer decision'},'PATCH');
    phase='busy';const running=chat(busy,'KEEP_THREAD_BUSY');running.catch(()=>{});
    await Promise.race([busyStarted,pause(12000).then(()=>{throw Error('slow provider did not start');})]);
    const confirm={operation:'confirm',id:plan.id,selected:[first,second,changed,busy],confirm:true};
    const [result,replay]=await Promise.all([batch(confirm),batch(confirm)]);
    assert.equal(result.ok,true);assert.deepEqual(result.results,replay.results);
    const byId=new Map(result.results.map(row=>[row.sessionId,row]));
    assert.equal(byId.get(first).status,'applied',JSON.stringify(byId.get(first)));
    assert.equal(byId.get(second).status,'applied',JSON.stringify(byId.get(second)));
    assert.equal(byId.get(changed).reason,'thread_batch.target_changed');assert.equal(byId.get(busy).reason,'thread_batch.target_busy');
    assert.equal((await get(first)).title,'Picked name');assert.equal(await get(second),undefined);assert.equal((await get(untouched)).id,untouched);
    assert.equal((await batch({...confirm,selected:[untouched]})).ok,false);
    t.ok(true,'one confirmation applies rename+delete exactly once, preserves unselected, busy and changed targets, and reports partial results');
    releaseBusy();await running;
    phase='steward';payload=[{action:'rename',sessionId:untouched,title:'Steward proposed'}];
    const response=await(await request('/api/steward/message',{message:'STEWARD_SELECTED'})).text();
    const steward=(await batch({operation:'pending'})).plans.find(p=>p.origin==='steward');
    assert.ok(steward,response.slice(-1800));assert.equal((await get(untouched)).title,'Leave alone');
    assert.ok(offered.has('threads_batch_propose')&&offered.has('steward_threads_batch_propose'),'model schemas expose both proposal entry points');
    const disabled = await request('/api/config', {stewardEnabledV1:false});
    assert.equal(disabled.status, 200);
    assert.equal((await batch({operation:'confirm',id:steward.id,selected:[untouched],confirm:true})).ok,false);
    assert.equal((await get(untouched)).title,'Leave alone');
    assert.equal((await batch({operation:'dismiss',id:steward.id})).ok,true);
    assert.equal((await batch({operation:'confirm',id:steward.id,selected:[untouched],confirm:true})).ok,false);
    t.ok(true,'steward proposes via its model turn; revoking its workspace authority or dismissing the card prevents execution');
  } finally {
    releaseBusy?.();if(server)killOwnTree(server);if(provider)await provider.close();
    assert.equal(path.dirname(root),tmp);fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
}
main().catch(error=>t.fail(error.stack)).finally(()=>t.done());
