'use strict';
// Run with the same Node and model for both builds. Inputs are extracted app/server.js
// and app/src/13ap-session-fulltext-index.js. Only the temporary home is populated.
require('../lib/self-isolate-home');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const Module=require('node:module'), assert=require('node:assert/strict');
const { fixture }=require('../lib/fulltext-owned-producer-fixture');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function memory(server){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-index-timing-'));
  process.env.RUYI_HOME=process.env.WIN_CLAUDE_WORKBENCH_HOME=home;
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({configSchema:9,semanticRetrievalV1:true,
    runtimeMemoryVectorRecallV1:true,memoryAutoSemanticAdditionsV1:true,autoImportClaudeCodeMcp:false}));
  const mod=new Module(server,module);mod.filename=server;mod.paths=Module._nodeModulePaths(path.dirname(server));
  mod._compile(fs.readFileSync(server,'utf8')+'\nmodule.exports.check={memoryProjectDir,loadMemoryRegistry,memoryHeaderPrewarm,memorySemanticRecall,SemanticRuntimeHooks};',server);
  const {memoryProjectDir,loadMemoryRegistry,memoryHeaderPrewarm,memorySemanticRecall,SemanticRuntimeHooks:runtime}=mod.exports.check;
  try{
    const cwd=path.join(home,'project');fs.mkdirSync(cwd);
    const dir=memoryProjectDir(cwd);fs.mkdirSync(dir,{recursive:true});
    for(let i=0;i<128;i++){
      const fact='项目 '+i+' 的周报必须包含每周进度、阻塞项和下一阶段的负责人。';
      fs.writeFileSync(path.join(dir,'weekly'+i+'.md'),['---','name: Weekly '+i,'description: '+fact,'type: reference','createdAt: 2026-10-01T12:00:00.000Z','---',fact].join('\n'));
    }
    const until=Date.now()+90000;
    do{await runtime.prepare({deadline:until,budgetMs:2000});if(!runtime.descriptor().available)await sleep(200);}
    while(!runtime.descriptor().available&&Date.now()<until);
    assert.ok(runtime.descriptor().available,JSON.stringify(runtime.descriptor()));
    const registry=await loadMemoryRegistry(cwd);assert.equal(registry.length,128);
    const start=performance.now();
    memoryHeaderPrewarm.schedule(cwd);
    while(memoryHeaderPrewarm.pending()&&performance.now()-start<180000)await sleep(20);
    const ms=Math.round(performance.now()-start);assert.equal(memoryHeaderPrewarm.pending(),0);
    const warm=performance.now(), headers=await memorySemanticRecall.prime(registry),refs=await memorySemanticRecall.primeReference();
    for(const r of [headers,refs]){assert.equal(r.status,'ready');assert.equal(r.encoded,0);assert.ok(r.cached>0);}
    return {model:runtime.descriptor().modelFingerprint,entries:registry.length,headers:headers.cached,references:refs.cached,ms,cachedCheckMs:Math.round(performance.now()-warm)};
  }finally{await runtime.shutdown();fs.rmSync(home,{recursive:true,force:true});}
}
async function history(file,previous){
  const f=await fixture({module:file});
  try{
    const ids=Array.from({length:128},(_,n)=>'S'+n);
    for(const sid of ids)await f.put(sid,Array.from({length:24},(_,i)=>({id:'m'+i,role:i%2?'assistant':'user',content:sid+' '+i+' 检查备份和回退计划。'.repeat(12)})));
    const api=vm.runInNewContext('SessionFullTextIndex',f.hookContext);
    const old=previous?vm.runInNewContext(fs.readFileSync(previous,'utf8')+'\nSessionFullTextIndex;',{...f.hookContext}):api;
    const run=async(implementation=api)=>{
      let scans=0;
      const index=implementation.create({...f.host,vectors:false,backgroundPolicy:async()=>({index:true,semantic:false}),scan:(...args)=>{scans++;return f.host.scan(...args);}});
      const start=performance.now();
      for(let i=0;i<500;i++){const r=await index.backgroundTick();if(!r.again)break;}
      assert.ok(index.backgroundComplete());return {ms:Math.round(performance.now()-start),scans};
    };
    const generations=()=>ids.map(sid=>JSON.parse(fs.readFileSync(path.join(f.sessions,'_fulltext-index-v1',sid,'manifest.json'))).generation);
    const cold=await run(), initial=generations(), restart=await run();assert.deepEqual(generations(),initial);
    // Recreate the library with the prior implementation before testing the upgrade.
    if(previous){
      for(const sid of ids)await f.put(sid,Array.from({length:24},(_,i)=>({id:'m'+i,role:i%2?'assistant':'user',content:sid+' '+i+' 恢复备份和回退计划。'.repeat(12)})));
      await run(old);
      assert.ok(generations().every((gen,i)=>gen!==initial[i]));
    }
    const prior=generations();
    for(const sid of ids)fs.utimesSync(path.join(f.sessions,sid+'.messages.ndjson'),new Date(0),new Date(0));
    const restored=await run(),reused=generations().filter((g,i)=>g===prior[i]).length;
    return {sessions:ids.length,messagesPerSession:24,cold,restart,restored,reused};
  }finally{await f.close();}
}
(async()=>{
  const app=path.resolve(process.argv[2]),server=path.join(app,'server.js');
  const sha256=require('crypto').createHash('sha256').update(fs.readFileSync(server)).digest('hex');
  const stats={sha256,node:process.version,memory:await memory(server),history:await history(path.join(app,'src','13ap-session-fulltext-index.js'),process.argv[3])};
  console.log(JSON.stringify(stats));
})().catch(error=>{console.error(error);process.exitCode=1;});
