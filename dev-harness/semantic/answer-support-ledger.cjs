'use strict';
// Reconstruct only the two hash-locked development fixtures using the matched package and source tree.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

async function collect(ports,fixture,docs,questions,audit) {
  const f = await fixture({enabled:true, privacy:'enhanced'});
  try {
    Object.assign(f.context,ports);
    let counter = null;
    if (audit) {
      const runtime = ports.SemanticRuntimeHooks;
      f.context.SemanticRuntimeHooks = {...runtime,encode:async(texts,options)=>{
        if (counter && (options.role === 'query' || options.role === 'document')) {
          counter[options.role+'Calls']++;
          counter[options.role+'Texts'] += texts.length;
        }
        return runtime.encode(texts,options);
      }};
    }
    const ids = new Map();
    for (const [i,doc] of docs.entries()) {
      const sid = 'S'+String(i).padStart(3,'0');
      ids.set(sid,doc.id);
      await f.put(sid,[{role:'user',id:'m0',turnSeq:1,content:doc.text}],{head:{title:'',summary:'',cwd:''}});
    }
    await f.index.prepare(null);
    const search = query => f.ui(query,null,()=>f.hooks.search(query,5));
    const until = Date.now()+240000;
    let warm;
    do {
      warm = await search('inspection notes for maintenance');
      if (warm.semantic?.coverage==='complete' || (warm.semantic?.cachedFragments>0 && warm.semantic.cachedFragments===warm.semantic.candidateFragments)) break;
      await delay(150);
    } while(Date.now()<until);
    const lists=[];
    for (const q of questions) {
      if (audit) counter={queryCalls:0,queryTexts:0,documentCalls:0,documentTexts:0};
      const reply=await search(q);
      if (audit) {
        audit.push({...counter,coverage:reply.semantic?.coverage,status:reply.semantic?.status,
          policyId:reply.semantic?.admission?.policyId??null});
        counter=null;
      }
      if (!audit) assert.equal(reply.semantic?.coverage,'complete','incomplete development search');
      lists.push(Array.from(reply.results,hit=>{
        const id=ids.get(hit.reference?.sessionId??hit.id);
        assert.ok(id && typeof hit.snippet==='string');
        return {id,snippet:hit.snippet};
      }));
    }
    return lists;
  } finally {await f.close();}
}

async function main(tree,pkg,mode,input,out,option) {
  assert.ok(option === undefined || option === '--audit-encodes');
  const audit = option ? {} : null;
  const server=path.resolve(pkg,'app/server.js');
  const bytes=fs.readFileSync(server);
  const hash=sha(bytes);
  assert.equal(hash,sha(fs.readFileSync(path.resolve(tree,'ruyi-workbench/app/server.js'))));
  const {fixture}=require(path.resolve(tree,'dev-harness/lib/fulltext-consumer-fixture'));
  const source=fs.readFileSync(path.resolve(input));
  const fixtureSha256=sha(source);
  assert.equal(fixtureSha256,mode==='pairs'?'22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2':'63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-qa-snippets-'));
  process.env.RUYI_HOME=process.env.WIN_CLAUDE_WORKBENCH_HOME=home;
  process.env.RUYI_DISABLE_SEMANTIC='0';
  delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT;
  delete process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  const mod=new Module(server,module);
  mod.filename=server;mod.paths=Module._nodeModulePaths(path.dirname(server));
  mod._compile(bytes.toString()+'\nmodule.exports.probe={SemanticRuntimeHooks,SemanticRetrieval,SemanticWindowPolicy,SemanticRuntimeTransportProof,SemanticOriginalWindows};',server);
  const ports=mod.exports.probe,runtime=ports.SemanticRuntimeHooks;
  try {
    const deadline=Date.now()+90000;let ready;
    do {ready=await runtime.prepare({deadline});if(!ready.available)await delay(150);}while(!ready.available && Date.now()<deadline);
    assert.equal(ready.modelFingerprint,'sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73');
    let queries;
    if(mode==='pairs'){
      const pairs=JSON.parse(source.toString().replace(/^\uFEFF/,''));
      const pools={};
      for(const kind of ['positive','negative']){
        if (audit) audit[kind]=[];
        pools[kind]=await collect(ports,fixture,pairs.map((p,i)=>({id:'S'+i,text:p[kind]})),pairs.map(p=>p.query),audit?.[kind]);
      }
      queries=pairs.map((p,i)=>({query:p.query,group:p.category,target:'S'+i,positivePool:pools.positive[i],negativePool:pools.negative[i]}));
    }else{
      assert.equal(mode,'dev');
      const corpus=require(path.resolve(input));
      if (audit) audit.development=[];
      const lists=await collect(ports,fixture,corpus.documents,corpus.queries.map(q=>q.text),audit?.development);
      queries=corpus.queries.map((q,i)=>({query:q.text,group:q.group,kind:q.kind,relevant:q.relevant,candidates:lists[i]}));
    }
    fs.writeFileSync(out,JSON.stringify({serverSha256:hash,model:ready.modelFingerprint,fixtureSha256,mode,queries,...(audit?{encodes:audit,runnerSha256:sha(fs.readFileSync(__filename)),nodeSha256:sha(fs.readFileSync(process.execPath)),lockSha256:sha(fs.readFileSync(path.resolve(pkg,'resources/gemma2/portable-lock.json')))}:{})})+'\n',{flag:'wx'});
    console.log(mode,queries.length,sha(fs.readFileSync(out)));
  }finally{await runtime.shutdown();fs.rmSync(home,{recursive:true,force:true});}
}
main(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
