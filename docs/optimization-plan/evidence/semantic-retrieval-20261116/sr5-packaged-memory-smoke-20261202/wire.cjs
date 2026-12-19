'use strict';
// Run each arm in a new temporary product home. The provider is local; the retrieval engine is the package's Gemma.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict'), crypto = require('node:crypto'), Module = require('node:module');
const [repoArg, pkgArg, outArg, arm] = process.argv.slice(2);
assert.ok(['default','off'].includes(arm));
const repo=fs.realpathSync(repoArg), pkg=fs.realpathSync(pkgArg), out=path.resolve(outArg);
if (fs.existsSync(out)) throw Error('Choose a fresh output filename');
const sha = bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const requireFixture=name=>require(path.join(repo,'dev-harness',name));
const {releaseEnvironment}=requireFixture('lib/release-checks');
const {startFakeProvider,textFrames}=requireFixture('lib/fake-openai-provider');
const corpus=requireFixture('semantic/auto-recall-dev-corpus.cjs');
const members=corpus.library(36), questions=['q003','q006','q145'].map(id=>corpus.queries.find(q=>q.id===id));
assert.equal(questions.length,3);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-sr5-wire-'));
const data=path.join(dir,'data'), cwd=path.join(dir,'project');
fs.mkdirSync(data);fs.mkdirSync(cwd);
Object.assign(process.env,releaseEnvironment(path.join(dir,'home'),data));
for(const key of ['RUYI_DISABLE_SEMANTIC','RUYI_SEMANTIC_GEMMA2_ROOT','RUYI_SEMANTIC_GEMMA2_LOCK_SHA256']) delete process.env[key];
const server=path.join(pkg,'app/server.js'), serverCode=fs.readFileSync(server);
const nodeFile=path.join(pkg,'runtime/node/node.exe');
assert.equal(fs.realpathSync(process.execPath).toLowerCase(),fs.realpathSync(nodeFile).toLowerCase());
const report={
  boundary:'Synthetic 36-header development corpus; real packaged single Gemma and native runSessionTurn; observer reads the production preflight return, local chat provider records the actual HTTP chat request. Retains only known fixture memory IDs and digests of prompt bytes.',
  serverSha256:sha(serverCode), nodeSha256:sha(fs.readFileSync(nodeFile)),
  modelLockSha256:sha(fs.readFileSync(path.join(pkg,'resources/gemma2/portable-lock.json'))),
  corpusSha256:sha(fs.readFileSync(path.join(repo,'dev-harness/semantic/auto-recall-dev-corpus.cjs'))),
  codeSha256:sha(fs.readFileSync(__filename)), librarySize:members.length, arm, rows:[]
};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let model, provider;
async function main() {
  provider=await startFakeProvider({handler(){return textFrames('OK');}});
  const config={configSchema:9,semanticRetrievalV1:true,runtimeMemoryVectorRecallV1:true,
    activeProvider:'wire',providers:[{id:'wire',type:'openai-compat',apiStyle:'chat',model:'fixture',baseUrl:provider.url+'/v1',apiKey:'',contextWindow:128000}],
    permissionMode:'bypass',defaultWorkspace:cwd,workspaces:[{path:cwd,read:true,write:true}],
    includeWorkbenchMcp:false,autoImportClaudeCodeMcp:false,allowDesktopTools:false,desktopMcp:{enabled:false,autodetect:false},
    memoryAutoProposeEnabled:false,stewardThreadBriefV1:false,schedulerEnabledV1:false,contextAutoCompactEnabled:false,privacyModeV1:'off'};
  if(arm==='off')config.memoryAutoSemanticAdditionsV1=false;
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
  const mod=new Module(server,module);mod.filename=server;mod.paths=Module._nodeModulePaths(path.dirname(server));
  mod._compile(serverCode.toString('utf8')+
    '\nmodule.exports.sr5Test={readConfig, memoryGlobalDir, memoryProjectDir, SemanticRuntimeHooks, pending:()=>memoryHeaderPrewarm.pending(), get preflight(){return resolveMemoryPreflight;}, set preflight(fn){resolveMemoryPreflight=fn;}};',server);
  const app=mod.exports, api=app.sr5Test;
  model=api.SemanticRuntimeHooks;
  const materialized=await api.readConfig();
  report.config={storedKey:Object.hasOwn(config,'memoryAutoSemanticAdditionsV1'),storedValue:config.memoryAutoSemanticAdditionsV1??null,readValue:materialized.memoryAutoSemanticAdditionsV1};
  assert.equal(report.config.readValue,arm==='default');
  const paths={global:api.memoryGlobalDir(),project:api.memoryProjectDir(cwd)};
  for(const p of Object.values(paths))fs.mkdirSync(p,{recursive:true});
  for(const [i,m] of members.entries()){
    const stamp=new Date(Date.UTC(2026,9,1)+i*60000).toISOString();
    const md=['---','name: '+m.name,'description: '+m.description,'type: '+m.type,'createdAt: '+stamp,'---',m.description].join('\n');
    fs.writeFileSync(path.join(paths[m.scope],m.id+'.md'),md);
  }
  const until=Date.now()+90000;
  while(!model.descriptor().available && Date.now()<until){await model.prepare({budgetMs:2000,deadline:until});await sleep(100);}
  report.descriptor={ready:model.descriptor().available,model:model.descriptor().modelFingerprint};assert.equal(report.descriptor.ready,true);
  const prime=await app.createSession({title:'Prime synthetic headers',cwd});prime.turnSeq=1;
  const warmStart=Date.now();
  await api.preflight(prime,cwd,corpus.queries[0].text,null,materialized);
  while(api.pending()&&Date.now()-warmStart<180000)await sleep(100);
  assert.equal(Boolean(api.pending()),false);
  report.prewarmMs=Date.now()-warmStart;
  const preflight=api.preflight;let captured=[];
  api.preflight=async function(...args){
    const result=await preflight(...args);
    const s=result.status.semantic || {};
    captured.push({status:s.status||null,semanticOnlyMatches:s.semanticOnlyMatches??0,addition:s.semanticAddition?.status??null,
      entries:result.entries.map(entry=>entry.id)});
    return result;
  };
  for(const q of questions){
    captured=[];
    const session=await app.createSession({title:'Synthetic wire case '+q.id,cwd,engineRoute:{engine:'openai',providerId:'wire'}});
    const index=provider.requests.length;
    const result=await app.runSessionTurn({sessionId:session.id,message:q.text,cwd,source:'http',onEvent(){}});
    const requests=provider.requests.slice(index).filter(r=>r.stream && r.messages.some(m=>m.role==='user'&&JSON.stringify(m.content).includes(q.text)));
    assert.equal(result.ok,true);assert.ok(requests.length>0);assert.equal(captured.length,1);
    const wires=requests.map(request=>{
      const messages=request.messages.map(m=>({role:m.role,text:typeof m.content==='string'?m.content:JSON.stringify(m.content)}));
      const links=members.map(m=>m.id).filter(id=>messages.some(m=>m.text.includes('['+id+'](')));
      return {requestSha256:sha(request.raw),memoryIds:links,memoryRoles:[...new Set(messages.filter(m=>links.some(id=>m.text.includes('['+id+']('))).map(m=>m.role))]};
    });
    const row={id:q.id,query:q.text,group:q.group,relevant:q.relevant,preflight:captured[0],provider:wires};
    report.rows.push(row);
    console.log(JSON.stringify(row));
  }
}
main().catch(error=>{report.fatal=error.stack;process.exitCode=1;}).finally(async()=>{
  try {if(model)report.shutdown=await model.shutdown();} finally {if(provider)await provider.close();fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');}
});
