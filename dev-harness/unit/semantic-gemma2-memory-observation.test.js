'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{functionBlock,constBlock}=require('../lib/source-slice');
const source=name=>fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/src',name),'utf8');
function setup(){const fakeToken=Object.freeze({});const c=vm.createContext({require,Buffer,Date,WeakRef,crypto,MemorySemanticHooks:{},SemanticRuntimeTransportProof:Object.freeze({snapshot:()=>fakeToken,verify:result=>({...result,vectors:result.vectors.map(v=>v.slice()),truncated:result.truncated?.slice()}) ,method:()=>fakeToken,isMethod:value=>value===fakeToken,lifecycle:()=>fakeToken})}),retrieval=source('06h-retrieval-index.js');vm.runInContext([constBlock(source('00-boot.js'),'SemanticFailurePolicy'),source('06h9-semantic-policy.js'),source('06ha-semantic-retrieval.js'),constBlock(retrieval,'RETRIEVAL_TEXT_CAP'),functionBlock(retrieval,'retrievalTerms'),source('06hc-memory-semantic.js'),functionBlock(source('10-context-governance.js'),'observationWindowAdmission')].join('\n'),c);const model=vm.runInContext('SemanticWindowPolicy.CONTRACT',c),calls=[];c.testRuntime={descriptor:()=>({modelId:model.modelId}),prepare:async()=>({available:true,policyReady:true,modelId:model.modelId,modelFingerprint:model.modelFingerprint,retrievalThresholds:{search:.70,automatic:null}}),encode:async(texts,opts)=>{calls.push({role:opts.role,texts:[...texts]});await opts.beforeEncode?.();return {ok:true,modelFingerprint:model.modelFingerprint,vectors:texts.map(text=>{const score=opts.role==='query'?1:/needle fact/.test(text)?.99:/accepted/.test(text)?.9:.1;return[score,Math.sqrt(1-score*score),...Array(766).fill(0)];})};}};const api=vm.runInContext('const scorer=SemanticRetrieval.create(testRuntime);let observationSemanticRetrieval=scorer;({MemorySemanticRecall,observationWindowAdmission,SemanticRetrieval,prime:scorer.prime,score:scorer.score});',c);return{c,api,calls,model};}
function memory(f,entries){return f.api.MemorySemanticRecall.create({fallback:()=>({entries,fillKeys:new Set()}),enabled:()=>true,budgetSafe:()=>true,lexical:(_r,q)=>entries.map(entry=>({entry,shared:entry.text.includes('needle')?1:0,score:1})),key:entry=>entry.id,text:entry=>entry.text,searchText:entry=>entry.text,descriptor:f.c.testRuntime.descriptor,score:f.api.score});}
const context=()=>({scopeId:'scope',check:async()=>{}});
test('actual memory Gemma2 global strongK bypass preserves lexical and never refills semantic winner',async()=>{const f=setup(),entries=[{id:'strong',memoryVersion:'1',text:'needle fact'},{id:'other',memoryVersion:'1',text:'accepted other text'}],r=await memory(f,entries).search(entries,'needle fact',5,{},context());a.deepEqual(Array.from(r.matched,e=>e.id),['strong']);a.equal(r.semantic.coverage.complete,true);a.equal(r.semantic.admissionPolicy,'embeddinggemma2-memory-distinct-k3-cos070-v1');});
test('actual memory weak header is independently admitted, rejected sibling not retained as match',async()=>{const f=setup(),entries=[{id:'good',memoryVersion:'1',text:'accepted needle subject'},{id:'bad',memoryVersion:'1',text:'needle unrelated'}],r=await memory(f,entries).search(entries,'needle fact',5,{},context());a.deepEqual(Array.from(r.matched,e=>e.id),['good']);a.equal(r.matches.has('bad'),false);a.equal(r.semantic.coverage.complete,true);});
test('actual memory authority denial after prepare preserves original falsy reason and sends no document',async()=>{const f=setup(),entries=[{id:'one',memoryVersion:'1',text:'accepted needle subject'}];let count=0,caught=Symbol();try{await memory(f,entries).search(entries,'needle fact',5,{}, {scopeId:'scope',check:async()=>{if(++count===2)throw 0;}});}catch(e){caught=e;}a.equal(caught,0);a.equal(f.calls.length,0);});
test('152 D1: send preflight reranks keyword hits by Gemma score but does not promote a semantic-only header',async()=>{
  const f=setup(), entries=['needle subject','accepted needle guide','accepted different wording','unrelated'].map((text,i)=>({id:'m'+i,text}));
  const recall=f.api.MemorySemanticRecall.create({
    fallback:()=>({entries:[entries[0],entries[1],entries[2]],fillKeys:new Set(['m2'])}),
    enabled:()=>true,budgetSafe:()=>true,lexical:()=>entries.slice(0,2).map(entry=>({entry,shared:1,score:1})),
    key:entry=>entry.id,text:entry=>entry.text,score:f.api.score,prime:f.api.prime
  });
  a.equal((await recall.prime(entries)).status,'ready');
  const r=await recall.rank(entries,'needle fact',3,{},context());
  // 9c0e1d8f promoted the admitted rule fill m2 to a match (['m1','m2','m0'], semanticOnlyMatches 1). Pure-semantic additions
  // (memoryAutoSemanticAdditionsV1, default on since 2026-12-01) never nominate a listed rule fill, so m2 stays a fill either way;
  // this standalone vm has no 01c, so the switch reads off here (the on path is pinned by memory-auto-semantic-additions.e2e.js).
  a.deepEqual(Array.from(r.entries,e=>e.id),['m1','m0','m2']);
  a.equal(r.fillKeys.has('m2'),true);a.equal(r.semantic.semanticOnlyMatches,0);
  a.equal(r.semantic.automaticCandidates,false);
  a.equal(r.semantic.coverage.complete,true);
});
function observationArgs(f,fragments,extra={}){return{scopeId:'observation:scope',deadline:Date.now()+1000,poolComplete:true,check:async()=>{},fieldText:row=>row.full,identity:row=>({sourceId:row.id,field:'tool.content',revision:'r',epoch:'e',sourceRevision:'sr'}),coordinates:row=>[row.start,row.start+row.text.length],order:row=>[row.id],identities:fragments.map(row=>[row.id,row.start]),...extra};}
test('actual observation helper raw snapshot obeys one globalK and independent weak windows',async()=>{const f=setup(),fragments=[{id:'A',start:0,text:'accepted needle subject',full:'accepted needle subject'},{id:'B',start:0,text:'needle unrelated',full:'needle unrelated'}],r=await f.api.observationWindowAdmission('needle fact',fragments,observationArgs(f,fragments));a.deepEqual(Array.from(r.scored.admission.accepted),[true,false]);a.equal(r.weak.get(r.keys[0]),true);a.equal(r.weak.get(r.keys[1]),false);a.equal(r.complete,true);});
test('actual committed-message helper never uses raw hidden ID for whole-field eligibility or encode',async()=>{const f=setup(),mask='[[RUYI_PVT:KEY:'+('a'.repeat(32))+']]',projected='accepted '+mask+' subject',fragments=[{id:'A',start:0,text:projected,full:projected,raw:'OP-12 private hidden value'}],r=await f.api.observationWindowAdmission('Decision OP-12',fragments,observationArgs(f,fragments,{geometry:'privacy-projected-v1'}));a.deepEqual(Array.from(r.scored.admission.accepted),[false]);a.ok(f.calls.every(call=>call.texts.every(text=>!text.includes('private hidden value'))));a.equal(r.complete,true);});
test('actual observation authority denial and falsy cancellation remain original and produce no inference',async()=>{for(const value of [0,false,'']){const f=setup(),fragments=[{id:'A',start:0,text:'accepted subject',full:'accepted subject'}],signal=new AbortController();signal.abort(value);let caught=Symbol();try{await f.api.observationWindowAdmission('needle fact',fragments,observationArgs(f,fragments,{signal:signal.signal}));}catch(e){caught=e;}a.equal(caught,value);a.equal(f.calls.length,0);}});

test('Gemma2 searches short memory headers beyond the first 64 without filling unrelated matches',async()=>{
  const f=setup();
  const entries=Array.from({length:90},(_,i)=>({id:'m'+i,memoryVersion:'1',text:'unrelated '+i}));
  entries[89].text='accepted needle subject';
  const result=await memory(f,entries).search(entries,'needle fact',128,{},context());
  a.deepEqual(Array.from(result.matched,entry=>entry.id),['m89']);
  a.equal(result.semantic.coverage.selectedHeaders,90);
  a.equal(result.semantic.coverage.complete,true);
});

test('Gemma2 explicit recall can return more than 64 individually matched memories',async()=>{
  const f=setup();
  const entries=Array.from({length:90},(_,i)=>({id:'m'+i,memoryVersion:'1',text:'needle fact '+i}));
  const result=await memory(f,entries).search(entries,'needle fact',85,{},context());
  a.equal(new Set(Array.from(result.matched,entry=>entry.id)).size,85);
  a.equal(result.semantic.coverage.complete,true);
});

test('explicit semantic memory search admits up to three different matching facts',async()=>{
  const f=setup(), entries=['accepted one','accepted two','accepted three','accepted four','unrelated'].map((text,i)=>({id:'m'+i,text,memoryVersion:'1'}));
  const r=await memory(f,entries).search(entries,'how to divide a rollout',8,{},context());
  a.deepEqual(Array.from(r.matched,e=>e.id),['m0','m1','m2']);
  a.equal(r.semantic.coverage.complete,true);
});

test('a named literal is checked on the visible field, while unlabelled acronyms can paraphrase',async()=>{
  const f=setup(),entries=['accepted light','accepted shipyard','accepted label: SHIP.'].map((text,i)=>({id:'d'+i,text,memoryVersion:'1'}));
  const search=query=>memory(f,entries).search(entries,query,8,{},context());
  for(const q of ['编号 SHIP','keyword:SHIP','标记：SHIP']){
    const r=await search(q);
    a.deepEqual(Array.from(r.matched,e=>e.id),['d2'],q);
  }
  a.equal((await search('how does HTTP work')).matched.length,3);
});

test('send-time discovery keeps keyword fallback while warming and checks the source before encoding', async () => {
  const f=setup(), entries=[{id:'one',text:'accepted extra header'}];
  const host={fallback:()=>({entries:[],fillKeys:new Set()}),enabled:()=>true,lexical:()=>[],
    key:entry=>entry.id,text:entry=>entry.text,score:f.api.score};
  const cold=f.api.MemorySemanticRecall.create({...host,score:async()=>({status:'loading'})});
  const fallback=await cold.rank(entries,'question',8,{},context());
  a.equal(fallback.semantic.status,'loading');a.equal(fallback.entries.length,0);
  const denied=Error('source revoked');
  // Cache the header first. A cached vector still requires a live source check before use.
  const memory=f.api.MemorySemanticRecall.create({...host,prime:f.api.prime});
  a.equal((await memory.prime(entries)).status,'ready');
  f.calls.length=0;
  await a.rejects(memory.rank(entries,'question',8,{},{
    scopeId:'scope',check:async(_phase,watched)=>{if(watched?.includes(entries[0]))throw denied;},
  }),error=>error===denied);
  a.equal(f.calls.some(call=>call.role==='document'),false);
});
// 162 号文 删2 的前提:「撤权就停、失败退回关键词」两条规则,要在产品走的这条路上有测试,旧路才能删。
function twoHits(score){const f=setup(),entries=[{id:'a',memoryVersion:'1',text:'needle one'},{id:'b',memoryVersion:'1',text:'needle two'}];
  const recall=f.api.MemorySemanticRecall.create({fallback:()=>({entries,fillKeys:new Set()}),enabled:()=>true,budgetSafe:()=>true,
    lexical:()=>entries.map(entry=>({entry,shared:1,score:1})),key:entry=>entry.id,text:entry=>entry.text,searchText:entry=>entry.text,score:score||f.api.score,prime:f.api.prime});
  return{f,entries,recall};}
test('on the present path a failing semantic layer leaves the keyword matches, for a search and at send time',async()=>{
  const {entries,recall}=twoHits(async()=>{throw Error('semantic.owner_identity');});
  const found=await recall.search(entries,'needle',5,{},context());
  a.deepEqual([found.semantic.status,Array.from(found.entries,e=>e.id)],['unavailable',['a','b']]);
  const sent=await recall.rank(entries,'needle',2,{},context());
  a.deepEqual([sent.semantic.status,Array.from(sent.entries,e=>e.id)],['unavailable',['a','b']]);
});
test('on the present path a right that is withdrawn stops a search and a send; nothing comes back',async()=>{
  const {entries,recall}=twoHits(),revoked=Error('source revoked');
  for(const call of [check=>recall.search(entries,'needle',5,{},{scopeId:'scope',check}),check=>recall.rank(entries,'needle',2,{},{scopeId:'scope',check})]){
    let asked=0;await a.rejects(call(async()=>{if(++asked===2)throw revoked;}),error=>error===revoked);
  }
});
test('when the model cannot score, a search still returns every keyword match, past the newest 128 too',async()=>{
  // The model answers with a state (not installed, loading, too slow); nothing is thrown.
  for(const status of ['unavailable','loading','timeout','overloaded']){
    const f=setup();const recall=f.api.MemorySemanticRecall.create({fallback:()=>({entries:[],fillKeys:new Set()}),enabled:()=>true,lexical:rows=>rows.map(entry=>({entry,shared:1,score:1})),key:entry=>entry.id,text:entry=>entry.text,score:async(_query,texts)=>({status,scores:texts.map(()=>null)})});
    const entries=Array.from({length:140},(_,n)=>({id:'m'+n,memoryVersion:'1',text:'needle '+n}));
    const found=await recall.search(entries,'needle',140,{},context());
    a.deepEqual([found.semantic.status,found.matched.length],[status,140],status);
  }
});
test('without a model a named code still has to stand in the text, like with one',async()=>{
  const entries=['accepted light','accepted shipyard','accepted label: SHIP.'].map((text,i)=>({id:'d'+i,text,memoryVersion:'1'}));
  for(const status of ['unavailable','loading','timeout']){
    const {f}=twoHits(),recall=f.api.MemorySemanticRecall.create({fallback:()=>({entries:[],fillKeys:new Set()}),enabled:()=>true,lexical:rows=>rows.map(entry=>({entry,shared:1,score:1})),key:entry=>entry.id,text:entry=>entry.text,searchText:entry=>entry.text,score:async(_query,texts)=>({status,scores:texts.map(()=>null)})});
    const found=await recall.search(entries,'keyword:SHIP',8,{},context());
    a.deepEqual([found.semantic.status,Array.from(found.matched,e=>e.id)],[status,['d2']]);
  }
});
test('in a library larger than the model reads at once nothing is judged, and every keyword hit stays',async()=>{
  const f=setup(),entries=Array.from({length:140},(_,i)=>({id:'m'+i,memoryVersion:'1',text:'needle unrelated '+i}));
  const found=await memory(f,entries).search(entries,'needle fact',140,{},context());
  a.deepEqual([found.semantic.status,found.matched.length,found.semantic.coverage.complete],['partial',140,false]);
});
