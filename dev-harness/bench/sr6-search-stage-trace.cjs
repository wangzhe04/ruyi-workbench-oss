'use strict';

// Test preload for the corrected Slim only. The package on disk stays byte-identical.
// Anchors must match exactly once. Replacements retain line numbers so a failed clock
// check can report its callers as lines in the original packaged server.js.
const assert = require('node:assert/strict');
const { AsyncLocalStorage } = require('node:async_hooks');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

const SERVER_SHA256 = 'b69dcd98bf6dd869709cebcfa08ba58fbe386fd7c70a2b0a372841402e1fbd94';
const symbol = Symbol.for('ruyi.sr6.searchStageObserver');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function instrument(source) {
  // The probe calls never wrap the returning promise or change scheduling in the natural run.
  function replace(anchor, replacement) {
    const at = source.indexOf(anchor);
    assert.ok(at >= 0 && source.indexOf(anchor, at + anchor.length) < 0, 'non-unique or absent SR6 anchor: ' + anchor);
    assert.equal(anchor.split('\n').length, replacement.split('\n').length);
    source = source.slice(0, at) + replacement + source.slice(at + anchor.length);
  }
  const trace = '__sr6SearchTrace';
  function mark(anchor, stage, fields = '{}') {
    replace(anchor, trace + ".mark('" + stage + "'," + fields + ');' + anchor);
  }
  replace("const http = require('http');", "const " + trace + "=globalThis[Symbol.for('ruyi.sr6.searchStageObserver')];const http = require('http');");
  replace('const check=()=>{cap.assert();if(Date.now()>=deadline)throw timeout;};',
    trace + '.budget(deadline,budget);const check=()=>{cap.assert();if(' + trace + ".expired('request',deadline))throw timeout;};");
  mark('const metas=await metadata(check,timeout)', 'metadata.begin');
  mark('await acquire();found=await index.search(q,token,poolLimit,searchOptions({semanticDeferred:', 'index.acquire');
  replace('async function search(query,context,limit=20,options={}){',
    'async function search(query,context,limit=20,options={}){' + trace + ".mark('index.scan');");
  mark('semanticState=await semantic.score(query,texts,', 'score.begin', '{remainingMs:sliceDeadline-Date.now()}');
  mark('if(!gemmaMethod||candidates.length||isPaused()||!Number.isFinite(options.deadline))break;', 'score.end', '{status:semanticState.status}');
  mark('const descriptor=await runtime.prepare({scopeId,signal,deadline,', 'score.prepare');
  replace("if(Date.now()>=finishDeadline)return empty('timeout');",
    "if(" + trace + ".expired('score-prepare',finishDeadline))return empty('timeout');");
  replace("if(finishDeadline-Date.now()<minimumBudgetMs)return {ok:false,reason:'timeout'};",
    "if(finishDeadline-Date.now()<minimumBudgetMs){" + trace + ".mark('decision.encode-budget',{role,minimumMs:minimumBudgetMs,remainingMs:finishDeadline-Date.now()});return {ok:false,reason:'timeout'};}");
  mark("if(!await acquire(options,deadline,options.role,texts))", 'runtime.acquire', '{role:options.role}');
  mark('lease=true;aborted(options.signal);{const paused=softPaused();', 'runtime.acquired', '{role:options.role}');
  replace("if(deadline-Date.now()<minimum)return unavailable('timeout');",
    "if(deadline-Date.now()<minimum){" + trace + ".mark('decision.runtime-budget',{role:options.role,minimumMs:minimum,remainingMs:deadline-Date.now()});return unavailable('timeout');}");
  mark('const onAfter=await enabled();', 'runtime.enabled-check', '{id,role:options.role}');
  replace('await guard();aborted(options.signal);if(onAfter!==true)',
    trace + ".mark('runtime.authority-check',{id,role:options.role});await guard();aborted(options.signal);if(onAfter!==true)");
  mark('const dimension=descriptorValue.dimensions;if(value.modelFingerprint', 'runtime.validate', '{id,role:options.role}');
  mark("const validated=descriptor.modelId==='embeddinggemma-2-text-q4'?codecProof.verify", 'encode.validate', '{role}');
  mark('const readStarted=Date.now();', 'documents.resolve');
  replace("if(beforeEncode)await beforeEncode();status='timeout';break;",
    trace + ".mark('decision.document-budget',{remainingMs:admissionDeadline-Date.now()});if(beforeEncode)await beforeEncode();status='timeout';break;");
  mark('const encoding=encode([query],\'query\');', 'encode.query');
  mark('let result=await runtime.encode(texts,encodeOptions);', 'encode.begin', '{role,remainingMs:finishDeadline-Date.now()}');
  mark('const perText=(Date.now()-began)/Math.max(1,texts.length);', 'encode.end', "{role,status:result?.ok?'ready':result?.reason}");
  mark('sentAt=Date.now();r.child.stdin.write(', 'runtime.send', '{id,role:options.role,remainingMs:deadline-Date.now()}');
  mark('if(value===SOFT_TIMEOUT){const p=pending.get(id);', 'runtime.reply',
    "{id,role:options.role,status:value===SOFT_TIMEOUT?'soft-timeout':value?.ok?'ready':value?.reason,remainingMs:deadline-Date.now()}");
  mark('q=put(queries,qkey,result.vectors[0],queryLimit);', 'query.accepted');
  mark('if(!result.ok)return {...empty(result.reason),modelFingerprint:model};', 'query.joined', "{status:result.ok?'ready':result.reason}");
  replace('const prefetchBodies=async()=>{',
    'const prefetchBodies=async()=>{' + trace + ".mark('prefetch.begin');");
  replace('catch(error){if(error!==sourceExpired)throw error;}\n        };\n        const resolveTexts',
    "catch(error){if(error!==sourceExpired)throw error;}" + trace + ".mark('prefetch.end');\n        };\n        const resolveTexts");
  mark('check();await authoritative();\n        if(policyContext', 'verify.authority');
  // Clock probes evaluate Date.now once at the same comparison as the original.
  replace('Date.now()>=sourceDeadline)throw sourceExpired;', trace + ".expired('source',sourceDeadline))throw sourceExpired;");
  replace('Date.now()>=verificationDeadline)throw expired;', trace + ".expired('verify',verificationDeadline))throw expired;");
  replace('guard();await resolveTexts(semanticRows.map((_,n)=>n));guard();',
    trace + ".mark('verify.sources',{remainingMs:verificationDeadline-Date.now()});if(" + trace + ".control()&&SemanticRetrieval.hasScoreEvidence(semanticState))await " + trace + '.holdVerification(verificationDeadline);guard();await resolveTexts(semanticRows.map((_,n)=>n));guard();');
  mark('const coverage=await rawCoverage({context,access,seen:new Set(),sequences:new Map()}', 'verify.coverage');
  mark('const decision=await policy.evaluate({query,scopeId:access.scopeId', 'verify.policy');
  replace("status:!decision.complete&&Date.now()>=verificationDeadline?'timeout':semanticState.status",
    "status:!decision.complete&&" + trace + ".expired('policy',verificationDeadline)?(" + trace + ".mark('decision.verify-incomplete'),'timeout'):semanticState.status");
  mark('gemmaDecision={complete:false,policyId:SemanticWindowPolicy.CONTRACT.id}', 'decision.verify-timeout',
    "{guard:error===expired?'verify':'source'}");
  replace("if(error!==sourceExpired)throw error;const descriptor=typeof SemanticRuntimeHooks",
    "if(error!==sourceExpired)throw error;" + trace + ".mark('decision.score-source-timeout');const descriptor=typeof SemanticRuntimeHooks");
  mark('projectedCount++;const projected=await host.project(', 'result.project');
  mark('const covered=new Set(),coverageSequences=new Map()', 'result.coverage');
  mark('searchProofs.set(result,{context,access,sessionRanks', 'result.index', '{status:result.semantic?.status}');
  mark('proofResult=found;if(paused)', 'result.merge', '{status:found.semantic?.status}');
  mark('verified=await index.revalidate(proofResult,token,{check,timeout});', 'revalidate.begin');
  mark('await final(cap,false);check();', 'final.begin');
  replace('if(error===timeout){await final(cap);const enabled=cap.config.sessionSearchIndexV1',
    "if(error===timeout){" + trace + ".mark('decision.outer-timeout');await final(cap);const enabled=cap.config.sessionSearchIndexV1");
  mark('cap.emitted=true;const result=emit(value);', 'result.http', '{status:value.semantic?.status,reason:value.reason}');
  return source;
}

function install({server,output,positiveControlHash}) {
  assert.ok(server && output && !globalThis[symbol]);
  if (positiveControlHash !== undefined) assert.match(positiveControlHash, /^[a-f0-9]{64}$/);
  const original = fs.readFileSync(server);
  assert.equal(hash(original), SERVER_SHA256, 'SR6 stage probes require the verified Slim server');
  const transformed = instrument(original.toString('utf8'));
  const expectedURL = pathToFileURL(server).href;
  registerHooks({load(url,context,next) {
    const loaded = next(url,context);
    if (url !== expectedURL) return loaded;
    // Bundled Node reports an implicit CommonJS .js entry without a format on Windows.
    assert.ok(loaded.format==null || loaded.format==='commonjs');
    if (loaded.source != null) assert.equal(hash(loaded.source),SERVER_SHA256);
    return {...loaded,format:'commonjs',source:transformed};
  }});

  const local = new AsyncLocalStorage();
  const out = fs.createWriteStream(output,{fd:fs.openSync(output,'wx')});
  const knownStates = new Set(['ready','timeout','soft-timeout','partial','busy','overloaded','disabled','unavailable','empty','truncated','loading','deferred','deadline','index_changed']);
  function mark(stage,fields={}) {
    const record=local.getStore();
    if (!record || record.closed) return;
    const event={stage,monoNs:process.hrtime.bigint().toString()};
    if (record.deadline !== undefined) event.outerRemainingMs=record.deadline-Date.now();
    for (const [key,value] of Object.entries(fields)) {
      if (value === undefined) continue;
      if (key === 'reason' || key === 'status') event[key]=knownStates.has(value)?value:'other';
      else event[key]=value;
    }
    record.events.push(event);
  }

  globalThis[symbol] = {
    mark,
    budget(deadline,budgetMs) {
      const record=local.getStore();
      if (record) record.deadline=deadline;
      mark('request.budget',{budgetMs});
    },
    expired(guard,deadline) {
      const remainingMs=deadline-Date.now();
      const record=local.getStore();
      if (record && !record.closed) {
        if (remainingMs>0) {
          const last=record.lastCheck[guard] ||= {};
          last.deadline=deadline;
          last.remainingMs=remainingMs;
          last.monoNs=process.hrtime.bigint();
        } else {
          const previous=record.lastCheck[guard];
          // Capture only original server.js line numbers, never stack text, paths or source values.
          const serverLines=[...String(Error().stack).matchAll(/[\\/]server\.js:(\d+):\d+/g)].map(match=>Number(match[1]));
          mark('deadline.'+guard,{remainingMs,serverLines,...(previous?.deadline===deadline?{lastPass:{remainingMs:previous.remainingMs,monoNs:previous.monoNs.toString()}}:{})});
        }
      }
      return remainingMs<=0;
    },
    control() {
      const record=local.getStore();
      return positiveControlHash !== undefined && record?.hash===positiveControlHash && !record.injected;
    },
    async holdVerification(deadline) {
      local.getStore().injected=true;
      const waitMs=Math.max(1,deadline-Date.now()+25);
      mark('control.verify-wait.begin',{waitMs});
      await new Promise(resolve=>setTimeout(resolve,waitMs));
      mark('control.verify-wait.end');
    }
  };
  const emit=http.Server.prototype.emit;
  http.Server.prototype.emit=function(event,...args) {
    if (event!=='request') return emit.call(this,event,...args);
    const [req,res]=args;
    if (req.method!=='GET' || !req.url.startsWith('/api/sessions/search?')) return emit.call(this,event,...args);
    const url=new URL(req.url,'http://localhost');
    if (url.pathname!=='/api/sessions/search') return emit.call(this,event,...args);
    const record={hash:hash(url.searchParams.get('q')||''),events:[],lastCheck:{},closed:false};
    function finish(closedEarly) {
      if (record.closed) return;
      local.run(record,()=>mark(closedEarly?'http.close':'http.finish'));
      record.closed=true;
      out.write(JSON.stringify({hash:record.hash,http:res.statusCode,closedEarly,events:record.events})+'\n');
    }
    res.once('finish',()=>finish(false));
    res.once('close',()=>finish(true));
    return local.run(record,()=>{
      mark('http.begin');
      return emit.call(this,event,...args);
    });
  };
}

module.exports={install};
