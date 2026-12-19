'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), Module=require('node:module'), assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks'), {AsyncLocalStorage}=require('node:async_hooks');
const server=path.resolve(process.argv.splice(2,1)[0]), out=path.join(process.env.SR4_PROFILE_OUTPUT,'profile.ndjson');
process.argv[1]=server;
const als=new AsyncLocalStorage(), timers=new WeakMap();
const rt=globalThis.__sr4profile={
  phase:()=>als.getStore(), now:()=>performance.now(),
  record(r){fs.appendFileSync(out,JSON.stringify(r)+'\n');},
  beginAcquire(options){const r=als.getStore();if(r&&r.scope===options.scopeId)timers.set(options,performance.now());},
  endAcquire(options){const r=als.getStore();if(!r||!timers.has(options))return;r.leaseWaitMs+=performance.now()-timers.get(options);r.leases++;timers.delete(options);},
  sent(options,count){const r=als.getStore();if(r&&r.scope===options.scopeId)r[options.role+'Submitted']+=count;},
  install(api){
    const fn=api.window;
    api.window=async function(q,frags,opts){
      const r={scope:opts.scopeId,q,fragments:frags.length,startMs:Date.now(),guardCalls:0,guardMs:0,scoreMs:null,docsCachedAtScoreStart:null,queryCached:null,documentSubmitted:0,querySubmitted:0,leaseWaitMs:0,leases:0,encodes:[]};
      return als.run(r,async()=>{const start=performance.now(),check=opts.check;
        try{const v=await fn(q,frags,{...opts,check:async(...args)=>{const s=performance.now();r.guardCalls++;try{return await check(...args);}finally{r.guardMs+=performance.now()-s;}}});r.status=v?.scored?.status;r.coverage=v?.scored?.coverage;r.complete=v?.complete;return v;}
        finally{r.windowMs=performance.now()-start;rt.record(r);}
      });
    };
    const encode=api.runtime.encode;
    api.runtime.encode=async function(texts,o){const r=als.getStore();if(!r||r.scope!==o.scopeId)return encode(texts,o);const t=performance.now(),c=r.guardMs;
      try{const v=await encode(texts,o);r.encodes.push({role:o.role,count:texts.length,ms:performance.now()-t,guardMs:r.guardMs-c,reply:v.ok?'ok':v.reason,workerMs:v.metrics?.workerEncodeMs??null});return v;}
      catch(e){r.encodes.push({role:o.role,count:texts.length,error:e.code||e.name,ms:performance.now()-t});throw e;}
    };
    const svc=api.score,rawScore=svc.score;
    api.score={...svc,score:async function(...args){const r=als.getStore();if(!r)return rawScore(...args);const start=performance.now();try{return await rawScore(...args);}finally{r.scoreMs=performance.now()-start;}}};
  },
};
function once(source,needle,replace){const i=source.indexOf(needle);assert.ok(i>=0&&source.indexOf(needle,i+needle.length)<0,'marker '+needle);return source.replace(needle,()=>replace);}
const orig=Module._extensions['.js'];
Module._extensions['.js']=function(mod,file){if(path.resolve(file)!==server)return orig(mod,file);
  const input=fs.readFileSync(file);assert.equal(crypto.createHash('sha256').update(input).digest('hex'),'5dabf11971048da7188eda9fcc0d8c84b45ace259716e8f1496913b309b55889');
  let s=input.toString('utf8');
  s=once(s,'const needsDocuments=cachedDocuments.some(row=>!row);','if(globalThis.__sr4profile.phase()?.scope===scopeId){const trace=globalThis.__sr4profile.phase();trace.docsCachedAtScoreStart=cachedDocuments.filter(Boolean).length;trace.queryCached=Boolean(q);}const needsDocuments=cachedDocuments.some(row=>!row);');
  s=once(s,"if(!await acquire(options,deadline,options.role,texts))return unavailable('overloaded');lease=true;","globalThis.__sr4profile.beginAcquire(options);const acquired=await acquire(options,deadline,options.role,texts);globalThis.__sr4profile.endAcquire(options);if(!acquired)return unavailable('overloaded');lease=true;");
  s=once(s,'wrote=true;metrics.requests++;','globalThis.__sr4profile.sent(options,texts.length);wrote=true;metrics.requests++;');
  const entry='if (require.main === module) {';
  s=once(s,entry,"globalThis.__sr4profile.install({get window(){return observationWindowAdmission;},set window(v){observationWindowAdmission=v;},runtime:SemanticRuntimeHooks,get score(){return observationSemanticRetrieval||SemanticRetrieval.create(SemanticRuntimeHooks);},set score(v){observationSemanticRetrieval=v;}});\n"+entry);
  mod._compile(s,file);
};
Module._load(server,null,true);
