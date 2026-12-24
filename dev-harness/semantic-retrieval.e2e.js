'use strict';
// The scoring step that automatic memory and recall share (06ha), with a stand-in model. The conversation search no longer goes
// through it: its second group is tested in unit/session-search-related.test.js and unit/semantic-source-integrity.test.js.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRunner}=require('./lib/harness');
const {ok,done}=createRunner('SEMANTIC RETRIEVAL');
(async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');
  const primitive=vm.runInNewContext(source+'\nSemanticRetrieval;',{require,Date});
  const seen=[];let calls=0,enabled=true,model='fake-v1';
  const scorer=primitive.create({prepare:async()=>enabled?{available:true,modelFingerprint:model}:{available:false,reason:'disabled'},encode:async(texts,{role})=>{
    calls++;if(role==='document')seen.push(...texts);return {ok:true,modelFingerprint:model,vectors:texts.map(text=>role==='query'||text.includes('TARGET')?[1,0]:text.includes('Low')?[0.7,0.714]:[0,1])};}});
  const texts=['Literal Needle','has TARGET inside','Low'],score=()=>scorer.score('question',texts,{scopeId:'one'});
  const first=await score();
  ok(first.status==='ready'&&first.coverage.complete!==false&&first.scores[1]>0.99&&Math.abs(first.scores[2]-0.7)<0.01&&first.scores[0]<0.01,'every text gets its own score '+JSON.stringify([first.status,first.scores]));
  ok(seen.includes('Literal Needle'),'model receives the original spelling');
  const prior=calls;await score();ok(calls===prior,'warm cache avoids re-encoding');
  model='fake-v2';await score();ok(calls>prior,'model fingerprint isolates cached vectors');
  enabled=false;const off=await score();ok(off.status==='disabled'&&!primitive.hasScoreEvidence(off),'a disabled runtime gives no scores');
  const bad=primitive.create({prepare:async()=>({available:true,modelFingerprint:'x'}),encode:async()=>{throw Object.assign(Error('denied'),{code:'privacy.denied'});}});
  let denied=false;try{await bad.score('q',['d'],{scopeId:'x'});}catch(error){denied=error.code==='privacy.denied';}ok(denied,'security errors propagate');
  let batches=0;const interrupted=primitive.create({prepare:async()=>({available:true,modelFingerprint:'x'}),encode:async(list,{role})=>role==='document'&&++batches>1?{ok:false,reason:'timeout'}:{ok:true,modelFingerprint:'x',vectors:list.map(()=>[1,0])}});
  const partial=await interrupted.score('q',['a','b','c','d','e'],{scopeId:'x'});
  ok(partial.status==='timeout'&&partial.coverage.cached===4&&partial.scores[0]===1&&partial.scores[4]===null,'timeout preserves completed batch scores');
  done();
})().catch(error=>{console.error(error);process.exit(1);});
