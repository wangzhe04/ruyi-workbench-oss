'use strict';
// Reuse the checked-in Claude stream-json/Kimi ACP clients, launchers, real stdio MCP transport and HTTP fixture.
// This collector substitutes an isolated observation scenario for the lifecycle fixture's unrelated tool scenario.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
if(process.argv.length !== 5) throw Error('Usage: node managed-cli-probe.cjs <repository> <extracted-package> <new-output>');
const [repo, pkg, out] = process.argv.slice(2).map(p=>path.resolve(p));
fs.mkdirSync(out,{recursive:true});
const generated=path.join(out,'runner.cjs');
if(fs.existsSync(generated)) throw Error('Use a fresh output directory');
const fixture=path.join(repo,'dev-harness/internal-mcp-cli-lifecycle.e2e.js');
let src=fs.readFileSync(fixture,'utf8').replace(/\r\n/g,'\n');
function replace(start,end,body) {
  const at=src.indexOf(start), next=src.indexOf(end,at+start.length);
  if(at<0 || next<0 || src.indexOf(start,at+1)>=0) throw Error('Unexpected fixture at '+start);
  src=src.slice(0,at)+body+'\n'+src.slice(next);
}
function seedObservation(data,work) {
  const dir=path.join(data,'sessions'),id='sess_sr4_cli_origin',stamp=new Date(Date.now()-60000).toISOString();
  fs.mkdirSync(dir,{recursive:true});
  const fact='The pale cedar ledger has approved exactly 7318.42 CNY.';
  fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({schemaVersion:4,storageVersion:2,id,missionId:id,kind:'quick_ask',title:'Offline MCP source',cwd:work,summary:'',pinned:false,createdAt:stamp,updatedAt:stamp,turnSeq:1,messageCount:2,providerHistoryCount:0,mission:null}));
  fs.writeFileSync(path.join(dir,id+'.messages.ndjson'),[JSON.stringify({role:'user',content:fact,createdAt:stamp,turnSeq:1}), JSON.stringify({role:'assistant',content:'Recorded.',createdAt:stamp,turnSeq:1})].join('\n')+'\n');
  fs.writeFileSync(path.join(dir,id+'.provider.ndjson'),'');
}
async function exerciseCli(isNode) {
  check(!isNode,'expected main managed CLI');
  const {definition}=ownDefinition(), scenario=process.env.RUYI_LIFECYCLE_SCENARIO, reports=process.env.RUYI_LIFECYCLE_REPORTS;
  const report={scenario,client:scenario==='claude'?'fixture Claude stream-json':'fixture Kimi ACP',transport:'production stdio internal MCP'};
  const fact='The pale cedar ledger has approved exactly 7318.42 CNY.';
  const trap=path.join(reports,'transport-trap'),client=mcp(definition,trap);
  try {
    const init=await client.rpc('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'offline-sr4',version:'1'}});
    check(init.result?.serverInfo?.name==='ruyi','production MCP initialize');
    const list=await client.rpc('tools/list',{});
    report.offered=list.result?.tools?.some(t=>t.name==='observation_recall')===true;
    check(report.offered,'observation_recall not offered');
    const found=await client.call('observation_recall',{query:'pale cedar ledger',maxChars:8000});
    const hit=found.candidates?.find(c=>c.kind==='message' && c.role==='user' && c.snippet.includes(fact));
    report.query={ok:found.ok,code:found.code||found.error||found.rpcError,count:found.candidates?.length,coverage:found.messageCoverage,semantic:found.messageSemantic};
    check(hit && /^message:v2:/.test(hit.messageRef),'no source-backed message reference: '+JSON.stringify(report.query));
    const result=await client.call('observation_recall',{messageRef:hit.messageRef,offset:hit.offset,maxChars:1000});
    report.reference={family:'message:v2',sha256:digest(hit.messageRef),role:hit.role,kind:hit.kind,offset:hit.offset};
    report.page={ok:result.ok,content:result.content,coordinate:result.coordinate,exact:result.content===fact};
    check(result.ok && report.page.exact,'authorized reread did not return exact display message: '+JSON.stringify(report.page));
    const grantEnv={...definition.env};
    for(const key of ['WCW_HOST','WCW_PORT','WCW_TOKEN','WCW_SESSION_ID','RUYI_INTERNAL_MCP_CAP']) {
      if(!(key in grantEnv) && process.env[key]) grantEnv[key]=process.env[key];
    }
    // The outer process must replay the exact expired grant (Kimi inherits its grant). Only
    // this temporary test home sees it. It is removed before the post-turn rejection is recorded.
    fs.writeFileSync(path.join(reports,'transient-grant.json'),JSON.stringify({definition:{...definition,env:grantEnv},messageRef:hit.messageRef}),{mode:0o600});
    report.trapAbsent=!fs.existsSync(trap);
    check(report.trapAbsent,'transport opened its own data root');
    report.ok=true;
    return report;
  } catch(error) {
    report.error=error.message; throw error;
  } finally {
    await client.close();
    fs.writeFileSync(path.join(reports,'sanitized.json'),JSON.stringify(report,null,2));
  }
}
async function runObservation(scenario,data,work,reports,port,token,env) {
  const sid='sess_sr4_cli_origin',fact='The pale cedar ledger has approved exactly 7318.42 CNY.';
  const before=(await request(port,'/api/sessions/'+sid,token)).session;
  check(before?.messages?.[0]?.content===fact,'seed unavailable in served session');
  const events=await chat(port,token,sid);
  const sanitized=path.join(reports,'sanitized.json');
  check(fs.existsSync(sanitized),'managed client missing after normal turn: '+JSON.stringify(events.map(e=>e.type)));
  const report=JSON.parse(fs.readFileSync(sanitized));
  fs.writeFileSync(path.join(OUTPUT,scenario+'.json'),JSON.stringify(report,null,2));
  check(report.ok,'managed CLI: '+report.error);
  const transient=path.join(reports,'transient-grant.json');
  const {definition,messageRef}=JSON.parse(fs.readFileSync(transient));
  fs.unlinkSync(transient);
  const stale=mcp(definition,path.join(reports,'post-close-trap'),env);
  try {
    const response=await stale.rpc('tools/call',{name:'observation_recall',arguments:{messageRef,maxChars:1000}});
    const reason=String(response.error?.message||'');
    report.postTurn={sameReferenceSha256:digest(messageRef),refused:/^mcp_consumer\.setup_required:/.test(reason),contentAbsent:!JSON.stringify(response).includes(fact),code:reason.split(':')[0]};
    check(report.postTurn.refused && report.postTurn.contentAbsent,'stale actual grant was not rejected: '+reason);
  } finally {
    await stale.close(); fs.writeFileSync(path.join(OUTPUT,scenario+'.json'),JSON.stringify(report,null,2));
  }
}
replace('async function exerciseCli(isNode) {','async function fakeClaude()', [seedObservation,exerciseCli,runObservation].map(f=>f.toString()).join('\n')+'\nconst OUTPUT='+JSON.stringify(out)+';\nconst PACKAGE='+JSON.stringify(pkg)+';');
replace("        const body = 'FULL_MEMORY_'","      } catch (error) { fs.writeFileSync(path.join(base, 'serve-failure.log')","        await runObservation(scenario,data,work,reports,port,token,env);\n        t.ok(true,scenario+' managed main query / same-session exact reread / expired grant denial');");
src=src.replace('const port = await require(path.join(REPO', 'seedObservation(data,work); env.RUYI_DISABLE_SEMANTIC="1";\n      const port = await require(path.join(REPO')
  .replace('configSchema: 7, agentCliType: scenario','configSchema: 7, runtimeObservationRecallV1:true, runtimeObservationReducerV1:true, semanticRetrievalV1:false, agentCliType: scenario')
  .replace("spawn(process.execPath, [path.join(REPO, 'ruyi-workbench/app/server.js'), 'serve'", "spawn(path.join(PACKAGE,'runtime/node/node.exe'), [path.join(PACKAGE,'app/server.js'), 'serve'")
  .replace("const server = spawn(path.join(PACKAGE,'runtime/node/node.exe'), [path.join(PACKAGE,'app/server.js'), 'serve', '--port', String(port)], { env,", "const server = spawn(path.join(PACKAGE,'runtime/node/node.exe'), [path.join(PACKAGE,'app/server.js'), 'serve', '--port', String(port)], { cwd:PACKAGE, env,");
if(!src.includes('seedObservation(data,work); env.RUYI_DISABLE_SEMANTIC') || !src.includes('cwd:PACKAGE, env,') || !src.includes('runtimeObservationRecallV1:true')) throw Error('fixture substitution failed');
fs.writeFileSync(generated,src);
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.writeFileSync(path.join(out,'bindings.json'),JSON.stringify({serverSha256:hash(path.join(pkg,'app/server.js')),nodeSha256:hash(path.join(pkg,'runtime/node/node.exe')),fixtureSha256:hash(fixture),semantics:'disabled; observe CLI authorization and exact reread only'},null,2));
const run=cp.spawnSync(process.execPath,[generated,'--repo',repo],{stdio:'inherit',windowsHide:true});
process.exitCode=run.status===0?0:1;
