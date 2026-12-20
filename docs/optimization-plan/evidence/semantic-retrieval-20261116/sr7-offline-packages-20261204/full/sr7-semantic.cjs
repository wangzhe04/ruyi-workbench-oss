'use strict';
// node sr7-semantic.cjs <repo> <extracted package> <new evidence dir>
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout:wait} = require('node:timers/promises');
const [repo, original, out] = process.argv.slice(2).map(value=>path.resolve(value));
const profileRoot=process.argv[5] ? path.resolve(process.argv[5]) : out;
const {releaseEnvironment} = require(path.join(repo,'dev-harness/lib/release-checks.js'));
const {requestJson} = require(path.join(repo,'dev-harness/lib/lifetime-loopback-json.cjs'));
const {getFreePort} = require(path.join(repo,'dev-harness/free-port.js'));
const expectedFingerprint = 'sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73';
const read = name => JSON.parse(fs.readFileSync(name,'utf8'));
const sha = name => crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex');
const sid = 'sess-sr7-raincoats';
const guard = path.resolve(__dirname,'sr7-egress-guard.cjs');
const guardLog = path.join(out,'network-guard.ndjson');
const report = {started:new Date().toISOString(),platform:os.release(),testSha256:sha(__filename),guardSha256:sha(guard),phases:[]};
const save = () => fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
async function until(label, fn, ms = 110000) {
  const end = Date.now()+ms;
  do { const value=await fn(); if (value) return value; await wait(160); } while (Date.now()<end);
  throw Error('Timed out: '+label);
}
function seed(scene) {
  const data=path.join(scene,'data'), sessions=path.join(data,'sessions'), stamp='2026-12-01T00:00:00.000Z';
  fs.mkdirSync(sessions,{recursive:true});
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({configSchema:14,semanticRetrievalV1:true,workDataEncryptionV1:false,
    autoImportClaudeCodeMcp:false,importAgentInstructions:false,includeWorkbenchMcp:false,externalMcpServers:[],
    desktopMcp:{enabled:false,autodetect:false},providers:[],stewardEnabledV1:false,schedulerEnabledV1:false,defaultWorkspace:scene}));
  fs.writeFileSync(path.join(sessions,sid+'.json'),JSON.stringify({id:sid,storageVersion:2,title:'SR7 station raincoats',summary:'',cwd:scene,
    createdAt:stamp,updatedAt:stamp,turnSeq:1,messageCount:1,providerHistoryCount:0,messages:[],providerHistory:[]}));
  fs.writeFileSync(path.join(sessions,sid+'.messages.ndjson'),JSON.stringify({role:'user',content:'Station raincoats are stored by the stairs.',createdAt:stamp,turnSeq:1})+'\n');
  fs.writeFileSync(path.join(sessions,sid+'.provider.ndjson'),'');
}
function recordsFor(data,pid) {
  const journal=path.join(data,'gemma2-resident-owners');
  if (!fs.existsSync(journal)) return [];
  return fs.readdirSync(journal).filter(name=>name.startsWith('resident-owner-')).map(name=>read(path.join(journal,name))).filter(owner=>owner.service.pid===pid);
}
function alive(pid) { try {process.kill(pid,0);return true;} catch(e) {if(e.code==='ESRCH')return false;throw e;} }
async function run(phase, pkg, scene, healthy) {
  const port=await getFreePort(), data=path.join(scene,'data'), url='http://127.0.0.1:'+port;
  const inherited=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|SYSTEMDRIVE|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i.test(key)));
  const env={...releaseEnvironment(path.join(scene,'home'),data,inherited),PORT:String(port),WCW_TEST_NO_NET_ANCHORS:'1',
    HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HTTP_PROXY:'http://127.0.0.1:9',HTTPS_PROXY:'http://127.0.0.1:9',NO_PROXY:'127.0.0.1,localhost,::1',
    NODE_OPTIONS:'--require="'+guard.split(path.sep).join('/')+'"',SR7_GUARD_LOG:guardLog,SR7_PROBE_PHASE:phase};
  const fd=fs.openSync(path.join(out,phase+'.log'),'wx'); let child;
  try {child=cp.spawn(path.join(pkg,'runtime/node/node.exe'),[path.join(pkg,'app/server.js'),'serve'],{cwd:pkg,env,windowsHide:true,stdio:['ignore',fd,fd,'ipc']});}
  finally {fs.closeSync(fd);}
  const result={phase,pid:child.pid}; report.phases.push(result); save();
  const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
  const start=Date.now();
  try {
    const runtime=await until('new service publication',()=>{
      assert.equal(child.exitCode,null,'server stopped before publishing endpoint');
      try {const r=read(path.join(data,'runtime.json'));return r.pid===child.pid && r.port===port && r;}catch{return false;}
    });
    assert.equal(runtime.host,'127.0.0.1');
    const api=route=>requestJson(url,runtime.token,route,undefined,25000);
    const status=await until('semantic readiness '+phase,async()=>{
      const response=await api('/api/status'); const state=response.value.semanticRuntime;
      if (result.lastState!==state?.state) {result.lastState=state?.state;(result.statusTransitions??=[]).push({state:state?.state,reason:state?.reason,diagnosticCode:state?.diagnosticCode,afterMs:Date.now()-start});save();}
      return response.status===200 && (healthy ? state?.state==='ready' : state?.state==='cooldown' && state.reason==='assets_missing') && state;
    });
    result.readyAfterMs=Date.now()-start;result.runtimeState=status.state;result.diagnosticCode=status.diagnosticCode;result.runtimeReason=status.reason;
    const query=async value=>(await api('/api/sessions/search?q='+encodeURIComponent(value)));
    const response=await until('search result '+phase,async()=>{
      const response=await query('SR7 station raincoats');
      result.lastSemantic=response.value.semantic;save();
      if(response.status!==200 || !response.value.results?.some(row=>row.id===sid)) return false;
      return (healthy ? response.value.semantic?.status==='ready' && response.value.semantic.coverage==='complete' : response.value.semantic?.status!=='ready') && response;
    });
    result.search={status:response.status,semantic:response.value.semantic,ids:response.value.results.map(row=>row.id)};
    delete result.lastSemantic;
    const owners=recordsFor(data,child.pid);
    if(healthy) {
      assert.equal(response.value.semantic.modelFingerprint,expectedFingerprint);assert.equal(owners.length,1);
      result.workerPid=owners[0].worker.pid;assert(alive(result.workerPid));
      const para=await query('Where are the raincoats kept at the station?');
      assert.equal(para.status,200);assert.equal(para.value.semantic?.coverage,'complete');assert(para.value.results.some(row=>row.id===sid));
      result.paraphrase={ids:para.value.results.map(row=>row.id),semantic:para.value.semantic};
    } else {assert.equal(owners.length,0);assert.equal(response.value.semantic?.status,'unavailable');assert.equal(response.value.semantic?.coverage,'partial');assert.equal(response.value.semantic?.cachedFragments,0);}
    const traces=fs.readFileSync(guardLog,'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(row=>row.phase===phase);
    result.canaries=traces.filter(row=>row.event==='canary-blocked').map(({role,pid})=>({role,pid}));
    assert(result.canaries.some(row=>row.role==='service'&&row.pid===child.pid));
    if(healthy) assert(result.canaries.some(row=>row.role==='model'&&row.pid===result.workerPid));
    result.otherDenied=traces.filter(row=>row.event==='denied'&&row.host!=='192.0.2.1');
  } finally {
    if(child.connected) child.send('sr7-graceful-stop');
    const ended=await Promise.race([closed,wait(30000,undefined,{ref:false}).then(()=>null)]);
    if(!ended) {child.kill(); await closed;throw Error('service shutdown timeout');}
    result.exit=ended;
    assert.equal(ended.code,0);
    if(result.workerPid) {assert(!alive(result.workerPid));assert.equal(recordsFor(data,child.pid).length,0);result.workerExitObserved=true;}
    save();
  }
}
async function main() {
  assert.equal(process.platform,'win32');fs.mkdirSync(out);
  const relative=path.relative(original,out);assert(relative.startsWith('..'+path.sep)||path.isAbsolute(relative));
  const lockFile=path.join(original,'resources/gemma2/portable-lock.json'), lock=read(lockFile);
  const weight=lock.assets.toSorted((a,b)=>b.bytes-a.bytes)[0],entry=path.join(lock.assetsRoot,weight.path);
  const model=path.join(original,entry);assert.equal(sha(model),weight.sha256);
  report.model={fingerprint:expectedFingerprint,portableLockSha256:sha(lockFile),weight:weight.path,weightSha256:weight.sha256,weightBytes:weight.bytes};
  if (profileRoot!==out) fs.mkdirSync(profileRoot);
  report.profileVolumeFreeAtStart=Number(fs.statfsSync(profileRoot).bavail)*Number(fs.statfsSync(profileRoot).bsize);
  const clean=path.join(profileRoot,'clean-profile'), missing=path.join(profileRoot,'missing-profile'), damaged=path.join(out,'copy-missing-weight');
  seed(clean);await run('cold',original,clean,true);await run('restart',original,clean,true);
  assert.notEqual(report.phases[0].pid,report.phases[1].pid);
  // All other files remain byte-identical; only the model weight is withheld.
  const linkedAcc = { files:0, bytes:0 };
  const linkedOther = { files:0, bytes:0 };
  function copyForDegradation(source, target) {
    const rel=path.relative(original,source);
    if (rel===entry) return;
    const st=fs.lstatSync(source);
    if (st.isDirectory()) {
      fs.mkdirSync(target);
      for (const name of fs.readdirSync(source)) copyForDegradation(path.join(source,name),path.join(target,name));
    } else if (st.isFile() && rel.startsWith(path.join('mcp','ai-computer-control')+path.sep)) {
      fs.linkSync(source,target); linkedAcc.files++; linkedAcc.bytes+=st.size;
    } else if (st.isFile()) {
      fs.linkSync(source,target); linkedOther.files++; linkedOther.bytes+=st.size;
    } else throw new Error('Unexpected package entry type: '+rel);
  }
  copyForDegradation(original,damaged);
  assert(linkedAcc.files>17000);
  report.degradedCopy={withheldOnly:entry,readOnlyAccHardlinked:linkedAcc,readOnlyOtherFilesHardlinked:linkedOther};
  const restored=path.join(damaged,entry);assert(!fs.existsSync(restored));seed(missing);
  await run('missing',damaged,missing,false);
  fs.linkSync(model,restored);assert.equal(sha(restored),weight.sha256);
  await run('restored',damaged,missing,true);
  report.finished=new Date().toISOString();report.result='PASS';save();console.log('PASS '+out);
}
main().catch(error=>{report.error=String(error.stack||error);if(fs.existsSync(out))save();console.error(error);process.exitCode=1;});
