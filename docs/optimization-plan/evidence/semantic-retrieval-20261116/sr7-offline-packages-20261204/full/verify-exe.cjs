'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const [repo,pkg,out,head,scene=out]=process.argv.slice(2);
const {releaseEnvironment}=require(path.join(repo,'dev-harness/lib/release-checks.js'));
const {getFreePort}=require(path.join(repo,'dev-harness/free-port.js'));
const {killOwnTree}=require(path.join(repo,'dev-harness/lib/kill-own-tree.js'));
const {requestJson}=require(path.join(repo,'dev-harness/lib/lifetime-loopback-json.cjs'));
async function main() {
  fs.mkdirSync(out);
  const data=path.join(scene,'data'),home=path.join(scene,'home'),port=await getFreePort();
  const env={...releaseEnvironment(home,data),PORT:String(port),WCW_TEST_NO_NET_ANCHORS:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HTTP_PROXY:'http://127.0.0.1:9',HTTPS_PROXY:'http://127.0.0.1:9',NO_PROXY:'127.0.0.1,localhost,::1'};
  fs.mkdirSync(data,{recursive:true});
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({providers:[],desktopMcp:{enabled:false,autodetect:false},autoImportClaudeCodeMcp:false,stewardEnabledV1:false,schedulerEnabledV1:false}));
  const fd=fs.openSync(path.join(out,'exe.log'),'wx');
  const child=cp.spawn(path.join(pkg,'Ruyi.exe'),['serve','--port',String(port)],{cwd:pkg,env,stdio:['ignore',fd,fd],windowsHide:true});
  fs.closeSync(fd);
  const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
  const report={schema:1,sourceHead:head,variant:'full',entry:'Ruyi.exe serve',pid:child.pid};
  try {
    const end=Date.now()+70000;let rt;
    while(Date.now()<end && child.exitCode===null) {
      try {
        const v=JSON.parse(fs.readFileSync(path.join(data,'runtime.json'),'utf8'));
        if(v.pid===child.pid && v.port===port && v.host==='127.0.0.1') {rt=v;break;}
      } catch {}
      await wait(100);
    }
    assert(rt,'packaged executable did not publish its own loopback runtime');
    const base='http://127.0.0.1:'+port;
    const health=await requestJson(base,rt.token,'/health',undefined,10000);
    assert.equal(health.status,200);assert.equal(health.value.overlayId,rt.overlayId);
    const t=Date.now();const status=await requestJson(base,rt.token,'/api/status',undefined,90000);report.firstStatusAfterRequestMs=Date.now()-t;
    assert.equal(status.status,200);assert(status.value && status.value.semanticRuntime);
    report.health=health.status;report.authenticatedStatus=status.status;report.pidAndOverlayMatched=true;
    report.pass=true;
  } finally {
    if(child.exitCode===null && child.signalCode===null) killOwnTree(child);
    await Promise.race([closed,wait(15000,undefined,{ref:false}).then(()=>{throw Error('held EXE did not exit')})]);
    fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');
  }
  console.log('Packaged EXE health and status passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
