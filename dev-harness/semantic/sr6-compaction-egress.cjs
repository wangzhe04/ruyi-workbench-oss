'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const { setTimeout: pause } = require('node:timers/promises');
const { releaseEnvironment } = require('../lib/release-checks');
const { killOwnTree } = require('../lib/kill-own-tree');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const { getFreePort } = require('../free-port');

async function main() {
  const app = path.join(fs.realpathSync(process.argv[2]), 'app');
  const temp = fs.realpathSync.native(os.tmpdir());
  const sandbox = fs.mkdtempSync(path.join(temp,'ruyi-sr6-summary-'));
  const data = path.join(sandbox,'data');
  const secret = 'SR6PrivateSubjectDecember';
  const marker = 'SR6SummarySubject';
  const calls = [];
  let provider, child;
  try {
    fs.mkdirSync(data);
    Object.assign(process.env,releaseEnvironment(path.join(sandbox,'home'),data),{RUYI_DISABLE_SEMANTIC:'1'});
    provider = await startFakeProvider({handler(req) {
      const wire = JSON.stringify(req.messages);
      // Evaluate the assertions after the HTTP round trip so a failed contract still receives a reply.
      calls.push({ summary:req.body.stream===false, publicControl:wire.includes(marker),
        alias:wire.includes('[[RUYI_PVT:'), rawValue:wire.includes(secret),
        legacyRef:/history:\d+:[a-f0-9]{16}:\d+:[a-f0-9]{16}/.test(wire) });
      return textFrames('【目标】核对合成主题\n【已确认的决定】保留主题\n【未完成事项】无\n【当前执行状态】已完成:读取；正在进行:无；阻塞:无；下一步:无\n【关键文件与上下文】合成工具记录');
    }});
    fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({configSchema:14,permissionMode:'bypass',defaultWorkspace:data,
      runtimeObservationReducerV1:true,runtimeObservationRecallV1:true,semanticRetrievalV1:false,autoImportClaudeCodeMcp:false,
      providers:[{id:'fake',type:'openai-compat',label:'Synthetic',baseUrl:provider.url,apiKey:'synthetic',model:'fake-model'}],activeProvider:'fake'}));
    const srv = require(path.join(app,'server.js'));
    await srv.mutateConfig(config => Object.assign(config,{credentialEncryptionV1:true,privacyModeV1:'enhanced',
      privacyRulesV1:[{id:'sr6-compaction',kind:'literal',value:secret,category:'INTERNAL'}]}));
    const session = await srv.createSession({title:'Synthetic summary fixture',cwd:data});
    session.turnSeq = 1;
    const original = 'Public tool result with protected value ' + secret;
    const history = [
      {role:'user',content:marker+' '+secret+' is the subject of this synthetic task.'},
      {role:'assistant',content:'',tool_calls:[{id:'prior',type:'function',function:{name:'file_read',arguments:'{}'}}]},
      {role:'tool',tool_call_id:'prior',content:original},{role:'assistant',content:'Observed the synthetic result.'}
    ];
    const prefix = await srv.writeHistorySnapshot(session.id,1,history,true);
    assert.match(prefix,/^history:\d+:[a-f0-9]{16}$/);
    const legacy = prefix+':2:'+crypto.createHash('sha256').update(original).digest('hex').slice(0,16);
    session.providerHistory = history.map(row => row.role==='tool' ? {...row,content:'[Ruyi observation reduced · policy=fixture · rawRef='+legacy+']\n'+original} : row);
    session.messages = [history[0], history[3]];
    session.providerHistoryCursor = 2;
    session.engineRoute = {engine:'openai',providerId:'fake',model:'fake-model'};
    await srv.saveSession(session);
    const port=await getFreePort(),base='http://127.0.0.1:'+port;
    child=cp.spawn(process.execPath,[path.join(app,'server.js'),'serve','--port',String(port)],{cwd:app,windowsHide:true,stdio:'ignore'});
    let ready=false;
    for(let attempts=0;attempts<200&&!ready;attempts++){
      if(child.exitCode!==null)throw Error('packaged server exited');
      try{ready=(await fetch(base+'/health')).ok;}catch{}
      if(!ready)await pause(100);
    }
    assert.ok(ready);
    const token=(await (await fetch(base+'/')).text()).match(/name="wcw-token"\s+content="([a-f0-9]+)"/)?.[1];
    assert.ok(token);
    const response=await fetch(base+'/api/provider/compact',{method:'POST',headers:{'content-type':'application/json','x-wcw-token':token},
      body:JSON.stringify({sessionId:session.id,mode:'summary'}),signal:AbortSignal.timeout(60000)});
    const result=await response.json();
    assert.equal(response.status,200);
    assert.equal(result.ok,true,JSON.stringify({error:result.error,calls}));
    assert.equal(result.level,2);
    assert.ok(calls.length>0);
    for(const observation of calls)assert.deepEqual(observation,{summary:true,publicControl:true,alias:true,rawValue:false,legacyRef:false});
    console.log(JSON.stringify({status:'PASS',route:'/api/provider/compact',mode:'summary',httpStatus:response.status,level:result.level,calls}));
  } finally {
    if(child)killOwnTree(child);
    if(provider)await provider.close();
    assert.equal(path.dirname(sandbox),temp);
    fs.rmSync(sandbox,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
