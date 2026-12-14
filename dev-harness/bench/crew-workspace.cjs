'use strict';
// Real chat stream -> orchestrate_agents -> workflow nodes -> native file tools.
// Only model replies are scripted. Run: node dev-harness/bench/crew-workspace.cjs [teams] [members] [rounds] [path-to-Ruyi.exe]
require('../lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {getFreePort} = require('../free-port');
const {startFakeProvider, toolCallFrames, textFrames} = require('../lib/fake-openai-provider');
const {releaseEnvironment} = require('../lib/release-checks');
const {killOwnTree} = require('../lib/kill-own-tree');
const {requestJson} = require('../lib/lifetime-loopback-json.cjs');
const teams = Number(process.argv[2] || 4), members = Number(process.argv[3] || 8), rounds = Number(process.argv[4] || 3);
const cap = 3;
assert.ok([[teams,2,8],[members,5,32],[rounds,1,10]].every(([n,min,max])=>Number.isInteger(n) && n>=min && n<=max));
async function until(fn, ms=20000) {
  const end = Date.now()+ms;
  do { if (await fn()) return true; await delay(20); } while (Date.now()<end);
  return false;
}

async function main() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-crew-bench-'));
  const project=path.join(dir,'project'), data=path.join(dir,'data');
  fs.mkdirSync(data); fs.mkdirSync(project);
  const shared=path.join(project,'shared.txt');
  const range = size => Array.from({length:size},(_,n)=>n);
  const labels = range(rounds).flatMap(r=>range(teams).map(t=>'R'+r+'T'+t));
  fs.writeFileSync(shared, labels.map(id=>id+' pending').join('\n')+'\n');
  let child, fake, gate;
  const done=new Set(), failures=[], calls=new Set();
  try {
    const launches = new Set();
    fake = await startFakeProvider({async handler(req) {
      const msgs=req.messages, text=msgs.filter(m=>m.role==='user').map(m=>JSON.stringify(m.content)).join('\n');
      const member=text.match(/MEMBER-(R(\d+)T(\d+))N(\d+)/);
      if (member && String(msgs.find(m=>m.role==='system')?.content).includes('子任务执行体')) {
        const [,team,r,,index]=member, id=team+'N'+index, i=+index;
        const replies=msgs.filter(m=>m.role==='tool');
        const call=(name,args)=>toolCallFrames(name,args,'tool_'+id+'_'+replies.length);
        if (!replies.length) {
          if (calls.has(id)) failures.push('duplicate '+id);
          calls.add(id);
          if (i===0) {
            if (!gate.owner) {
              gate.owner=team;
              // Until each crew finishes an independent output the first writer
              // holds the shared lease. A parked waiter must free a slot.
              gate.progress=await until(()=>range(teams).every(t=>done.has('R'+r+'T'+t+'N3')),12000);
            }
            return call('file_read',{path:'shared.txt'});
          }
          if (i<3) {
            await until(()=>!!gate.owner,3000);
            return call('file_read',{path:'shared.txt'});
          }
          return call('file_write',{path:id+'.txt',content:id});
        }
        const last=JSON.parse(replies.at(-1).content);
        if (!last.ok) failures.push(id+' '+(last.code||last.error||'failed'));
        if (i===0 && replies.length===1) return call('file_edit',{path:'shared.txt',oldText:team+' pending',newText:team+' done'});
        done.add(id);
        return textFrames('Finished '+id);
      }
      const lead=Array.from(text.matchAll(/LEAD-(R\d+T\d+)/g)).at(-1)?.[1];
      // Steward polling sees multiple parent thread labels. Only a parent
      // offering the orchestration tool may launch the scripted workflow.
      if (!lead || !req.stream || !req.tools.some(t=>t.function?.name==='orchestrate_agents')) return textFrames('OK');
      const id='launch_'+lead;
      if (msgs.some(m=>m.role==='tool' && m.tool_call_id===id)) return textFrames('Team finished');
      if (launches.has(id)) {
        failures.push('duplicate parent submission '+lead);
        return textFrames('Already assigned');
      }
      launches.add(id);
      const nodes=range(members).map(n=>({
        id:'job'+n,task:'MEMBER-'+lead+'N'+n,toolTier:n===1||n===2?'read':'edit',
        ...(n===0?{resources:['file:shared.txt']}:{}),
        ...(n===members-1?{dependsOn:['job3']}:{}),
      }));
      return toolCallFrames('orchestrate_agents',{nodes,background:false},id);
    }});
    const pkg=path.resolve(__dirname,'../../ruyi-workbench'), port=await getFreePort(), origin='http://127.0.0.1:'+port;
    fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({
      configSchema:14,permissionMode:'bypass',toolLoadingMode:'full',defaultWorkspace:project,locale:'zh-CN',
      subagentMaxPerTurn:members,subagentMaxConcurrent:cap,subagentBudgetMigrated:true,stewardMaxParallelThreads:teams,
      stewardEnabledV1:true,stewardWorkspaceParallelV1:true,schedulerEnabledV1:false,semanticRetrievalV1:false,
      stewardGlobalMaxTurnsPerHour:2000,stewardGlobalMaxCostPerDay:0,
      autoImportClaudeCodeMcp:false,importAgentInstructions:false,includeWorkbenchMcp:false,externalMcpServers:[],
      desktopMcp:{enabled:false,autodetect:false},activeProvider:'fake',providers:[{id:'fake',label:'Fixture',
        type:'openai-compat',baseUrl:fake.url,apiKey:'fixture',model:'test-model',models:[{id:'test-model',label:'test-model'}]}]
    }));
    const env={...releaseEnvironment(path.join(dir,'user'),data),WCW_TEST_NO_NET_ANCHORS:'1',WCW_NO_BROWSER:'1'};
    const exe=process.argv[5] && path.resolve(process.argv[5]);
    const args=['serve','--port',String(port)];
    if (!exe) args.unshift(path.join(pkg,'app/server.js'));
    child=spawn(exe||process.execPath,args,{cwd:exe?path.dirname(exe):pkg,env,stdio:'ignore',windowsHide:true});
    const runtime=path.join(data,'runtime.json');
    assert.ok(await until(()=>fs.existsSync(runtime) && JSON.parse(fs.readFileSync(runtime)).pid===child.pid),'server did not start');
    const {token}=JSON.parse(fs.readFileSync(runtime));
    const api=async(route,body)=>(await requestJson(origin,token,route,body)).value;
    const ids=await Promise.all(range(teams).map(async n=>(await api('/api/sessions',{title:'Team '+n,cwd:project})).session.id));
    for (let r=0;r<rounds;r++) {
      gate={}; const start=Date.now();
      const turns=await Promise.all(ids.map(async(sessionId,t)=>{
        const response=await fetch(origin+'/api/chat/stream',{method:'POST',signal:AbortSignal.timeout(90000),
          headers:{'content-type':'application/json','x-wcw-token':token,origin},
          body:JSON.stringify({sessionId,message:'LEAD-R'+r+'T'+t,cwd:project,agentTeam:true})});
        const events=(await response.text()).split('\n').filter(s=>s.trim()).map(s=>JSON.parse(s));
        const begin=events.filter(e=>e.type==='agent_workflow'&&e.state==='start');
        assert.equal(begin.length,1,'unexpected workflows '+JSON.stringify(events.filter(e=>e.type==='error'||e.type==='result').map(e=>[e.type,e.ok,e.message?.slice(0,120)])));
        assert.ok(events.some(e=>e.type==='result'&&e.ok),'parent failed');
        const {run}=await api('/api/agent-runs/'+begin[0].id+'?sessionId='+sessionId);
        assert.equal(run.concurrency,cap);
        assert.equal(run.status,'succeeded',JSON.stringify(run.nodes.map(n=>[n.id,n.status,n.errorClass])));
        assert.equal(run.nodes.length,members);
        assert.ok(run.nodes.every(n=>n.attempts===1 && !n.waitingForResources?.length && !n.resourceBlockers?.length));
        return events.filter(e=>e.type==='agent_resource'&&e.state==='waiting');
      }));
      assert.ok(gate.progress,'crews could not produce independent files during shared lock');
      assert.deepEqual(failures,[]);
      const lines=fs.readFileSync(shared,'utf8').trim().split(/\r?\n/);
      for (const [idx,name] of labels.entries()) assert.equal(lines[idx],name+(idx<(r+1)*teams?' done':' pending'));
      for (const t of range(teams)) for (const n of range(members).slice(3)) {
        const key='R'+r+'T'+t+'N'+n;
        assert.equal(fs.readFileSync(path.join(project,key+'.txt'),'utf8').trim(),key);
      }
      assert.equal(done.size,(r+1)*teams*members);
      const waits=turns.flat();
      assert.ok(!waits.some(w=>w.resources.some(s=>s.startsWith('cwd-write:'))));
      assert.ok(waits.some(w=>w.waitId) && waits.some(w=>!w.waitId),'must exercise both tool and node waits');
      const row={round:r+1,teams,members,cap,nodes:teams*members,independentWrites:teams*(members-3),sharedEdits:teams,
        nodeWaits:waits.filter(w=>!w.waitId).length,toolWaits:waits.filter(w=>w.waitId).length,ms:Date.now()-start};
      console.log(JSON.stringify(row));
    }
    assert.equal(launches.size,teams*rounds);
    assert.deepEqual(failures,[]);
    console.log('PASS',done.size,'completed nodes across',teams*rounds,'workflows');
  } finally {
    if (child && child.exitCode===null) {const closed=new Promise(r=>child.once('close',r)); killOwnTree(child); await closed;}
    if (fake) await fake.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
