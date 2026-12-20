'use strict';
// Evaluate the shipped scorer through the encrypted source owner and UI disclosure path.
require('../lib/self-isolate-home');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const Module = require('node:module');
const assert = require('node:assert/strict');
const {fixture} = require('../lib/fulltext-consumer-fixture');
const full = require('./sr2-full-corpus.cjs');
const [mode, packageRoot, output, holdout, auditFile] = process.argv.slice(2);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fixtureHash = '63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3';
const topics = ['delivery schedule','garden watering','inventory records','camera lenses','building insulation','railway routes','book lending','weather station','office supplies','bicycle repair'];
async function main() {
  assert.ok(['smoke','performance','sustained','hot','quality','quality-warm','quality-full','freeze','bilingual','develop'].includes(mode));
  const fullQuality = mode === 'quality-full';
  const contrast = auditFile === '--dev-source-contrast';
  if (contrast) assert.equal(mode, 'quality-warm', 'source contrast only supports the consumed development corpus');
  // Development corpora pack forty messages per session like the full formal corpus.
  const develop = mode === 'develop', packed = fullQuality || develop;
  const longWarm=mode==='sustained'||mode==='hot'||packed;
  const server = path.resolve(packageRoot,'app/server.js');
  const bytes = fs.readFileSync(server);
  // Development runs may compare an older build; the report names the server it measured.
  if (!develop) assert.equal(sha(bytes),sha(fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/server.js'))));
  const handle = fs.openSync(output,'wx');
  const report = {mode,serverSha256:sha(bytes),samples:[],encryptedSource:true,privacy:'enhanced',model:null};
  const save = () => fs.writeFileSync(output, JSON.stringify(report,null,2)+'\n');
  fs.closeSync(handle);
  let f, runtime;
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'sr2-home-'));
  try {
    process.env.RUYI_HOME=home;
    process.env.WIN_CLAUDE_WORKBENCH_HOME=home;
    delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT;
    delete process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
    process.env.RUYI_DISABLE_SEMANTIC='0';
    const mod = new Module(server,module);
    mod.filename=server; mod.paths=Module._nodeModulePaths(path.dirname(server));
    mod._compile(bytes.toString()+'\nmodule.exports.sr2={SemanticRuntimeHooks,SemanticRetrieval,SemanticRuntimeTransportProof,SemanticOriginalWindows,SemanticWindowPolicy};',server);
    const ports=mod.exports.sr2;
    runtime=ports.SemanticRuntimeHooks;
    const cold=performance.now();
    let ready;
    do {
      ready=await runtime.prepare({deadline:Date.now()+(longWarm?60000:15000)});
      if(ready.available || (ready.state!=='loading' && !longWarm))break;
      await new Promise(r=>setTimeout(r,100));
    } while(performance.now()-cold<(longWarm?90000:30000));
    assert.equal(ready.available,true,JSON.stringify(ready));
    assert.equal(ready.modelId,'embeddinggemma-2-text-q4');
    report.coldReadyMs=performance.now()-cold; report.model=ready.modelFingerprint;
    const freezeFile = path.join(path.dirname(output),'freeze.json');
    if (mode === 'freeze' || fullQuality || (mode === 'hot' && fs.existsSync(freezeFile))) {
      const tools = {};
      for (const file of [__filename, require.resolve('./sr2-full-corpus.cjs'), require.resolve('./sr2-product-summary.cjs'), require.resolve('../lib/semantic-release-gates.cjs')]) {
        tools[path.basename(file)] = sha(fs.readFileSync(file));
      }
      const binding = {
        fixtureSha256:full.corpusHash, auditSha256:full.auditHash, serverSha256:report.serverSha256,
        sourceTree:full.sourceDigest(path.resolve(__dirname,'../../ruyi-workbench/app/src')),
        fixtureLibrary:full.sourceDigest(path.resolve(__dirname,'../lib')),
        model:report.model, nodeSha256:sha(fs.readFileSync(process.execPath)), tools,
        runtimeLockSha256:sha(fs.readFileSync(path.join(packageRoot,'resources/gemma2/portable-lock.json'))),
        qualityMode:'quality-full', performanceMode:'hot', queries:224, documents:1000,
        performanceQueries:20, performanceLogicalCpus:2, maxPrewarmMs:600000
      };
      if (mode === 'freeze') {
        assert.equal(path.basename(output),'freeze.json');
        Object.assign(report,binding,{frozenAt:new Date().toISOString(),completed:true});
        return;
      }
      const freezeBytes = fs.readFileSync(freezeFile);
      const freeze = JSON.parse(freezeBytes);
      assert.equal(freeze.mode, 'freeze');
      assert.equal(freeze.completed, true);
      for (const [key,value] of Object.entries(binding)) assert.deepEqual(freeze[key],value,key);
      assert.equal(path.basename(output), fullQuality ? 'quality-once.json' : 'hot.json');
      if (mode === 'hot') {
        report.availableCpus = os.availableParallelism();
        assert.equal(report.availableCpus, binding.performanceLogicalCpus, 'frozen two-CPU performance workload');
      }
      report.freezeSha256 = sha(freezeBytes);
    }
    let timings=[];
    f=await fixture({enabled:true,privacy:'enhanced'});
    Object.assign(f.context,ports,{SemanticRuntimeHooks:{...runtime,encode:async(texts,options)=>{
      const start=performance.now();
      try{return await runtime.encode(texts,options);}
      finally{if(options.role==='query')timings.push(performance.now()-start);}
    }}});
    let corpus;
    if (fullQuality) {
      report.fixtureSha256 = full.corpusHash;
      corpus = full.prepare(full.readFrozen(holdout, full.corpusHash), full.readFrozen(auditFile, full.auditHash));
    } else if (develop) {
      corpus = require(path.resolve(holdout));
      report.split = corpus.split;
      report.fixtureSha256 = sha(JSON.stringify([corpus.documents, corpus.queries]));
    } else if (mode === 'bilingual') {
      const file = process.argv.includes('--unseen') ? '../bench/bilingual/preview2-unseen.cjs'
        : process.argv.includes('--preview2') ? '../bench/bilingual/preview2-pairs.cjs' : '../bench/bilingual/bilingual-check.cjs';
      corpus = require(file);
      report.split = corpus.split;
      report.fixtureSha256 = sha(fs.readFileSync(require.resolve(file)));
    } else if(mode.startsWith('quality')){
      assert.equal(sha(fs.readFileSync(holdout)),fixtureHash);
      report.fixtureSha256=fixtureHash;
      corpus=require(path.resolve(holdout));
      assert.equal(corpus.documents.length,96); assert.equal(corpus.queries.length,268);
    }
    const map=new Map();
    if (packed) {
      for (const {sid, messages, ids} of full.sessions(corpus.documents)) {
        map.set(sid, ids);
        await f.put(sid, messages, {head:{title:'',summary:'',cwd:''}});
      }
    } else {
      const n=corpus?corpus.documents.length:mode==='smoke'?2:25;
      for(let i=0;i<n;i++){
        const sid='S'+String(i).padStart(3,'0');
        const texts=corpus?[corpus.documents[i].text]:Array.from({length:mode==='smoke'?2:40},(_,j)=>topics[(i+j)%topics.length]+' notes for inspection batch '+i+' section '+j);
        map.set(sid,corpus?corpus.documents[i].id:sid);
        await f.put(sid,texts.map((content,j)=>({role:'user',id:'m'+j,turnSeq:1,content})),{head:{title:'',summary:'',cwd:''}});
      }
    }
    const build=performance.now();
    await f.index.prepare(null);
    report.indexBuildMs=performance.now()-build;
    async function search(q) {
      timings=[];const start=performance.now();
      const r=await f.ui(q,null,()=>f.hooks.search(q,5));
      const ms=performance.now()-start;
      let sourceContrast;
      if (contrast) {
        const {requirements, supported, windows} = require('./admission-source-evidence.cjs');
        const need = requirements(q);
        sourceContrast = r.results.filter(hit => windows({id:'snippet',text:hit.snippet || ''})
          .some(window => window.clauses.some(clause => supported(need, clause, 4))))
          .map(hit => map.get(hit.reference?.sessionId ?? hit.id));
      }
      const resultDigest=sha(JSON.stringify(r.results.map(v=>[v.id,v.reference?.messageId,v.snippet,v.matchMode])));
      return {ms,resultDigest,sourceContrast,encodeMs:timings.slice(),status:r.semantic?.status,coverage:r.semantic?.coverage,fragments:r.semantic?.candidateFragments,cached:r.semantic?.cachedFragments,policy:r.semantic?.admission?.policyId,top:r.results.map(v=>packed?full.resolveHit(map,v):map.get(v.reference?.sessionId??v.id))};
    }
    const warmQuery = 'inspection notes for maintenance';
    const {sessionSearch, CONTRACT} = ports.SemanticWindowPolicy;
    // A uniform ten-field policy has no routing predicate. Older single-field
    // packages have no session policy. Query-routed packages expose both.
    const warmPolicyId = sessionSearch && (!sessionSearch.hasSnippetConstraint || sessionSearch.hasSnippetConstraint(warmQuery))
      ? sessionSearch.id : CONTRACT.id;
    const warm=performance.now();
    report.prewarm=[];
    do {
      let r;
      try { r=await search(warmQuery); }
      catch(error){
        report.prewarm.push({error:error.message});
        if(!longWarm && mode!=='quality-warm')break;
        await new Promise(resolve=>setTimeout(resolve,500));
        continue;
      }
      const {top,sourceContrast,...counts}=r; report.prewarm.push(counts); if(longWarm)save();
      // Prewarming can return a lexical-only or timed-out partial reply before
      // the scorer has a policy verdict. Keep that observation in the receipt.
      if (r.coverage==='complete' || (r.policy && r.status==='ready')) {
        assert.equal(r.policy,warmPolicyId);
      }
      if(r.coverage==='complete'||((mode==='quality-warm'||mode==='hot') && r.cached===r.fragments && r.cached>0))break;
    } while(performance.now()-warm<((mode==='hot'||packed)?600000:mode==='sustained'?300000:mode==='quality-warm'?180000:30000));
    if(mode==='hot')assert.equal(report.prewarm.at(-1)?.cached,1000,'complete the document cache before timing fresh queries');
    report.prewarmMs=performance.now()-warm;
    const queries=corpus?corpus.queries:Array.from({length:mode==='smoke'?2:20},(_,i)=>({text:'Which '+topics[i%10]+' tasks need '+(i<10?'inspection':'additional review')+'?',group:'performance'}));
    for(const q of queries){
      const label = fullQuality ? {querySha256:q.querySha256, category:q.category} : {};
      let r;
      try { r=await search(q.text); }
      catch(error){report.samples.push({...label,group:q.group,kind:q.kind,error:error.message});save();continue;}
      assert.ok(r.top.every(Boolean));
      const rank=corpus?r.top.findIndex(id=>q.relevant?.includes(id))+1:undefined;
      const {top,sourceContrast,...metrics}=r;
      if (sourceContrast) {
        metrics.sourceContrast = {hits:sourceContrast.length,rank:sourceContrast.findIndex(id=>q.relevant?.includes(id))+1};
      }
      if (mode === 'bilingual' || develop) Object.assign(label, {id:q.id,dir:q.dir,top});
      report.samples.push({...label,...metrics,group:q.group,kind:q.kind,hits:top.length,rank});
      save();
    }
    const counters=runtime.stats().backend;
    if(counters)report.runtime={starts:counters.starts,stops:counters.stops,faultRetries:counters.faultRetries,
      queryTexts:counters.queryTexts,documentTexts:counters.documentTexts};
    if (report.availableCpus) assert.equal(os.availableParallelism(), report.availableCpus);
    report.completed=true;
  } catch(e){report.error=e.message;throw e;}
  finally{save();if(runtime)await runtime.shutdown();if(f)await f.close();fs.rmSync(home,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
