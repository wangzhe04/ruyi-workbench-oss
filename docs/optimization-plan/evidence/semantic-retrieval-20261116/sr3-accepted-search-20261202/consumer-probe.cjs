'use strict';
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const crypto = require('node:crypto'), Module = require('node:module'), assert = require('node:assert/strict');
// Usage: <extracted>/runtime/node/node.exe sr3-consumer.cjs <extracted> <repository> <evidence-dir>
const [pkgArg,repoArg,outArg]=process.argv.slice(2);
if(!pkgArg||!repoArg||!outArg) throw Error('Expected extracted package directory, source repository directory and evidence directory.');
const pkg=path.resolve(pkgArg),repo=path.resolve(repoArg),output=path.resolve(outArg);
const {releaseEnvironment} = require(repo + '/dev-harness/lib/release-checks');
const {startFakeProvider, textFrames, toolCallFrames} = require(repo + '/dev-harness/lib/fake-openai-provider');
fs.mkdirSync(output,{recursive:true});
const run = fs.mkdtempSync(path.join(output,'run-')), data = path.join(run,'data'), cwd = path.join(run,'workspace');
fs.mkdirSync(data); fs.mkdirSync(cwd);
Object.assign(process.env, releaseEnvironment(path.join(run,'home'),data));
for(const k of ['RUYI_SEMANTIC_GEMMA2_ROOT','RUYI_SEMANTIC_GEMMA2_LOCK_SHA256','RUYI_DISABLE_SEMANTIC']) delete process.env[k];
const server = path.join(pkg,'app','server.js'), code = fs.readFileSync(server), sha = b=>crypto.createHash('sha256').update(b).digest('hex');
const mod = new Module(server,module); mod.filename=server; mod.paths=Module._nodeModulePaths(path.dirname(server));
assert.equal(sha(code),'5dabf11971048da7188eda9fcc0d8c84b45ace259716e8f1496913b309b55889');
assert.equal(path.resolve(process.execPath).toLowerCase(),path.resolve(pkg,'runtime/node/node.exe').toLowerCase());
mod._compile(code.toString('utf8') + '\nmodule.exports.acceptedProbe={SemanticRuntimeHooks,SessionFullTextHooks,handleApi,RUNTIME,runStewardTurn};',server);
const svc=mod.exports, p=svc.acceptedProbe, runtime=p.SemanticRuntimeHooks;
const lock=fs.readFileSync(path.join(pkg,'resources/gemma2/portable-lock.json'));
const model='sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73';
const token=crypto.randomBytes(16).toString('hex'), sleep=ms=>new Promise(r=>setTimeout(r,ms));
const needle='BAZALT7284', exact='The telescope has an alignment code '+needle+' and a backup passphrase ', secret='sk-'+'a7B8c9D0'.repeat(6);
const phrase='How can an interrupted download continue?', text='When a download is interrupted, the client resumes transferring at the last saved byte.';
const report={time:new Date().toISOString(),pkg,run,serverSha256:sha(code),node:process.execPath,lockSha256:sha(lock),checks:[],observations:{},limitations:['A scripted loopback chat provider emits tool calls. Retrieval uses packaged EmbeddingGemma 2.','No formal SR2 questions, remote LLM or browser used by this probe.']};
const save=()=>fs.writeFileSync(path.join(run,'sr3-consumer.json'),JSON.stringify(report,null,2)+'\n');
function check(name,value,detail){ report.checks.push({name,pass:Boolean(value),detail}); console.log((value?'PASS ':'FAIL ')+name+' '+JSON.stringify(detail??''));save(); }
function observe(name,value){report.observations[name]=value;save();}
const states=[];
const originalSearch=p.SessionFullTextHooks.search;
p.SessionFullTextHooks.search=async(...args)=>{const v=await originalSearch(...args);states.push({q:args[0],semantic:v.semantic,partial:v.partial,reason:v.reason,coverage:v.coverage,rows:v.results?.map(r=>({sid:r.id,mode:r.matchMode,ref:r.reference}))});return v;};
let host,fake,phase,callId,toolName,toolQuery,ids;
async function main(){
  fake=await startFakeProvider({handler(req){
    if(!req.stream||!phase) return textFrames('Done.');
    if(req.messages.some(m=>m.role==='tool'&&m.tool_call_id===callId))return textFrames('Finished.');
    if(!req.tools?.some(t=>(t.function?.name||t.name)===toolName))return textFrames('Tool unavailable.');
    return toolCallFrames(toolName,{q:toolQuery,limit:6},callId);
  }});
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({configSchema:9,semanticRetrievalV1:true,sessionSearchIndexV1:true,stewardEnabledV1:true,activeProvider:'probe',stewardProviderId:'probe',
    providers:[{id:'probe',type:'openai-compat',apiStyle:'chat',model:'fixture',baseUrl:fake.url+'/v1',apiKey:'',contextWindow:128000}],permissionMode:'bypass',defaultWorkspace:cwd,workspaces:[{path:cwd,read:true,write:true}],
    includeWorkbenchMcp:false,autoImportClaudeCodeMcp:false,toolLoadingMode:'adaptive',bridgeExternalToolsToProvider:false,allowDesktopTools:false,desktopMcp:{enabled:false,autodetect:false},memoryAutoProposeEnabled:false,stewardThreadBriefV1:false,schedulerEnabledV1:false,runtimeOptimizationShadowV1:false,contextAutoCompactEnabled:false,
    privacyModeV1:'off',openaiMaxToolIterations:4,locale:'zh-CN'}));
  async function seeded(title,id,body,kind){const s=await svc.createSession({title,cwd});if(kind)s.kind=kind;s.messages=[{id,role:'user',content:body,turnSeq:1}];s.turnSeq=1;await svc.saveSession(s);return s;}
  const target=await seeded('Field notes','public-m1',exact+secret+'.');
  const meaning=await seeded('Network notes','public-m2',text);
  const hidden=await seeded('Private ledger','private-m1',exact+'private content.','steward');
  ids={target:target.id,meaning:meaning.id,hidden:hidden.id};observe('syntheticSourceIds',ids);
  const agent=await svc.createSession({title:'Evidence collection',cwd,engineRoute:{engine:'openai',providerId:'probe'}});
  host=http.createServer((req,res)=>{p.handleApi(req,res,new URL(req.url,'http://localhost').pathname).catch(e=>{if(!res.headersSent)res.writeHead(500);res.end(JSON.stringify({error:e.message}));});});
  await new Promise(r=>host.listen(0,'127.0.0.1',r));p.RUNTIME.port=host.address().port;p.RUNTIME.token=token;
  const get=async(q,options={})=>{
    const url=new URL('http://127.0.0.1:'+host.address().port+'/api/sessions/search');url.searchParams.set('q',q);
    if(options.preview)url.searchParams.set('preview','1');
    const res=await fetch(url,{headers:options.noToken?{}:{'x-wcw-token':token}});
    return {status:res.status,body:await res.json()};
  };
  const denied=await get(needle,{noToken:true});check('HTTP missing token is rejected',denied.status===403,denied.status);
  const preview=await get(needle,{preview:true});observe('coldPreview',{status:preview.status,reason:preview.body.reason,partial:preview.body.partial,coverage:preview.body.coverage,semantic:preview.body.semantic});
  check('HTTP preview reports its pending or lexical-only coverage',preview.status===200&&(preview.body.partial===true||preview.body.lexicalPreview===true||preview.body.semantic?.coverage==='partial'),report.observations.coldPreview);
  const deadline=Date.now()+90000;while(!runtime.descriptor().available&&Date.now()<deadline){await runtime.prepare({budgetMs:4000,deadline});await sleep(150);}
  const desc=runtime.descriptor();observe('descriptor',{available:desc.available,model:desc.modelFingerprint,policyReady:desc.policyReady,state:desc.state,retrievalThresholds:desc.retrievalThresholds});
  check('real packaged Gemma ready',desc.available===true&&desc.modelFingerprint===model,report.observations.descriptor);
  if(!desc.available)throw Error('packaged runtime unavailable '+JSON.stringify(desc));
  const fetchReady=async(q)=>{const until=Date.now()+45000;let v;do{v=await get(q);if(v.body.semantic?.coverage==='complete'&&v.body.semantic?.status==='ready')return v;await sleep(350);}while(Date.now()<until);return v;};
  const referenceOK=(r,s,id,src,word)=>r?.sessionId===s&&r.messageId===id&&r.source==='content'&&r.coordinate==='utf16'&&r.turnSeq===1&&src.slice(r.matchStart,r.matchEnd)===word;
  const httpExact=await fetchReady(needle), body=httpExact.body,row=body.results?.find(r=>r.id===target.id);
  check('HTTP ready exact match re-reads original UTF16 range; private thread excluded and key redacted',httpExact.status===200&&body.semantic?.coverage==='complete'&&referenceOK(row?.reference,target.id,'public-m1',exact+secret+'.',needle)&&!body.results.some(r=>r.id===hidden.id)&&!JSON.stringify(body).includes(secret),{status:httpExact.status,ref:row?.reference,semantic:body.semantic});
  const semantic=await fetchReady(phrase);observe('httpParaphrase',{semantic:semantic.body.semantic,rows:semantic.body.results?.map(r=>({id:r.id,mode:r.matchMode,ref:r.reference}))});
  async function toolTurn(label,name,caller){
    phase=label;toolName=name;toolQuery=needle;callId='test_'+label;const at=fake.requests.length,traceAt=states.length;
    const request='查上次聊天记录，找到来源后收尾。';
    const events=[];const capture=e=>events.push(e.type);
    const result=label==='agent'?await svc.runSessionTurn({sessionId:caller.id,message:request,cwd,source:'http',onEvent:capture}):await p.runStewardTurn({trigger:'user',message:request,onEvent:capture});
    phase=null;
    const requests=fake.requests.slice(at),messages=requests.flatMap(r=>r.messages||[]).filter(m=>m.role==='tool'&&m.tool_call_id===callId);
    const payloads=messages.map(m=>{try{return JSON.parse(m.content);}catch{return {};}}), found=payloads.find(x=>Array.isArray(x?.results))||{};
    const r=found.results?.find(r=>r.sessionId===target.id);const trace=states.slice(traceAt).filter(s=>s.q===needle);
    const receipt={turnOk:result.ok??result.result?.ok,toolOffered:requests.some(r=>r.tools?.some(t=>(t.function?.name||t.name)===name)),toolReplies:messages.length,
      privateIdInReply:JSON.stringify(payloads).includes(hidden.id),rawKeyInReply:JSON.stringify(payloads).includes(secret),rawKeyOnWire:requests.some(r=>r.raw.includes(secret)),reference:r?.reference,coverage:found.coverage,semantic:trace.map(s=>s.semantic),events:[...new Set(events)]};
    observe(label,receipt);
    check(label+' provider tool loop returned checked source and excluded private thread/key',receipt.turnOk===true&&receipt.toolOffered&&messages.length>0&&referenceOK(r?.reference,target.id,'public-m1',exact+secret+'.',needle)&&!receipt.privateIdInReply&&!receipt.rawKeyInReply&&!receipt.rawKeyOnWire&&trace.some(x=>x.semantic?.coverage==='complete'&&x.semantic?.status==='ready'),receipt);
  }
  await toolTurn('agent','threads_search',agent);
  await toolTurn('steward','steward_threads_search');
  const forbidden=await svc.toolCall('steward_threads_search',{q:needle},{session:agent});
  check('ordinary session cannot invoke steward search',forbidden.ok===false&&forbidden.error==='steward.forbidden',forbidden.error);
  const privateRead=await svc.toolCall('thread_read',{sessionId:hidden.id},{session:agent});check('ordinary agent cannot read private source',privateRead.ok===false&&privateRead.error==='not_found',privateRead.error);
  const stewardCtx={id:'steward',kind:'steward',turnSeq:73};
  for(const [name,session] of [['threads_search',agent],['steward_threads_search',stewardCtx]]){
    const traceAt=states.length;
    let reply;const failClosed=[];
    for(let i=0;i<4;i++){
      reply=await svc.toolCall(name,{q:phrase,limit:6},{session});
      if(reply.ok||!/session_search\.(?:index_changed|source_changed)/.test(JSON.stringify(reply)))break;
      failClosed.push({error:reply.error,message:reply.message});await sleep(450);
    }
    const hit=reply.results?.find(x=>x.sessionId===meaning.id), ref=hit?.reference, trace=states.slice(traceAt).at(-1);
    const details={ok:reply.ok,error:reply.error,message:reply.message,failClosed,ref,mode:trace?.rows?.find(x=>x.sid===meaning.id)?.mode,semantic:trace?.semantic,sourceLength:text.length};
    check(name+' paraphrase returned source-backed snippet',reply.ok&&ref?.sessionId===meaning.id&&ref.messageId==='public-m2'&&ref.source==='content'&&trace?.semantic?.coverage==='complete',details);
  }
  const current=await svc.loadSession(target.id);current.messages[0].content='Superseded instrument note.';await svc.saveSession(current);
  const revised=await fetchReady(needle), old=revised.body.results?.some(r=>r.id===target.id&&r.reference?.messageId==='public-m1'&&r.snippet?.includes(needle));
  check('HTTP after committed rewrite excludes stale excerpt and private duplicate',revised.status===200&&revised.body.semantic?.coverage==='complete'&&!old&&!revised.body.results?.some(r=>r.id===hidden.id),{coverage:revised.body.semantic?.coverage,old});
  const unreadable=await svc.loadSession(meaning.id);unreadable.messages[0].attachments=[{id:'file_0123456789abcdef',name:'unavailable.pdf',size:135}];await svc.saveSession(unreadable);
  for(const [name,session] of [['HTTP',null],['threads_search',agent],['steward_threads_search',stewardCtx]]){
    const reply=name==='HTTP'?(await get('download')).body:await svc.toolCall(name,{q:'download',limit:6},{session});
    const coverage=reply.coverage, fullText=reply.scope?.fullText;
    check(name+' marks missing attachment incomplete',reply.ok&&coverage?.complete===false&&coverage.attachments?.unverifiedFullText>=1&&fullText===false,{coverage,fullText});
  }
  observe('runtimeStats',runtime.stats());
}
main().catch(e=>{report.fatal=String(e.stack||e);console.error(report.fatal);}).finally(async()=>{try{if(host)await new Promise(resolve=>host.close(resolve));await fake?.close();observe('shutdown',await runtime.shutdown());}finally{save();process.exitCode=report.fatal||report.checks.some(x=>!x.pass)?1:0;}});
