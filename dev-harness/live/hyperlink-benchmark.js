'use strict';
// Opt-in. Synthetic local records only. Nothing is written into a user project.
// node dev-harness/live/hyperlink-benchmark.js 100,1000,10000 10
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const {releaseEnvironment}=require('../lib/release-checks');
const {loadServerInternals}=require('../lib/server-internals');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const cut=v=>hash(v).slice(0,32);
const counts=(process.argv[2]||'100,1000,10000').split(',').map(Number), repeats=Number(process.argv[3]||10);
assert(counts.every(n=>Number.isInteger(n)&&n>1&&n<=10000) && counts.length<=8);
assert(Number.isInteger(repeats)&&repeats>=1&&repeats<=100);
const temp=path.resolve(os.tmpdir()),root=fs.mkdtempSync(path.join(temp,'ruyi-benchmark-'));
const data=path.join(root,'data'),registry=path.join(root,'components');
async function main(){
  fs.mkdirSync(data);fs.mkdirSync(registry);
  Object.assign(process.env,releaseEnvironment(path.join(root,'home'),data),{
    RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1'});
  const config={privacyModeV1:'off',toolbox:{autoDiscover:true,disabled:[]},desktopMcp:{enabled:false,autodetect:false},
    externalMcpServers:[],autoImportMcpServers:false};
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
  fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',
    run:{cwd:root,command:process.execPath,args:['--version']}}));
  const load=()=>loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpEntryFingerprint']);
  const app=load();
  const identity=cut(app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e=>e.id==='toolbox-kimodo')));
  for(const count of counts){
    const cwd=fs.mkdtempSync(path.join(root,'project-'));
    const dir=path.join(data,'hyperlink',hash(fs.realpathSync.native(cwd)));
    fs.mkdirSync(dir,{recursive:true});
    const ctx={session:{id:'probe',cwd,mcpServers:['toolbox-kimodo']},workingDir:cwd,config};
    const job=i=>cut('j'+i), run=i=>cut(identity+'/'+job(i)), file=i=>'jobs/'+job(i)+'/motion.npz';
    for(let i=0;i<count;i++){
      const a={ref:'rlink:'+run(i)+':0',type:'motion.clip',role:'master',bytes:4096,path:file(i),fps:30,
        frames:60,joints:77,skeleton:'somaskel77',sha256:hash('h'+i),fidelity:'native_skeleton'};
      const source=file(i-1), derived=i%20!==0;
      fs.writeFileSync(path.join(dir,run(i)+'.json'),JSON.stringify({schema:'ruyi.hyperlink.v1',run:run(i),jobId:job(i),identity,
        profile:'motion',state:'done',digest:hash(JSON.stringify([a])),artifacts:[a],updated:10000+i,created:10000+i,
        checks:[{name:'artifact_integrity',status:'passed'}],operation:derived?'motion_compose':'kimodo_generate',
        ...(derived?{sources:[source],sourceHashes:{[source]:hash('h'+(i-1))},settings:{unreal:false},timeline:{ranges:[
          {source,sourceStart:0,sourceEnd:60,sourceFps:30,startFrame:0,endExclusive:60}]}}:{})}));
    }
    for(const action of ['list','library','impact','brief']){
      const api=load().RuyiHyperLink;
      const refs=Array.from({length:Math.min(count,12)},(_,i)=>'rlink:'+run(i)+':0');
      const args=action==='impact'?{action,ref:refs[0],startFrame:1,endFrame:4}:
        action==='brief'?{action,brief:{activity:'walk',refs,budget:{generations:0}}}:{action};
      const times=[];
      for(let i=0;i<=repeats;i++){
        const before=performance.now(), value=await api.inspect(args,ctx,config);
        times.push(+(performance.now()-before).toFixed(2));
        assert(value.ok,JSON.stringify(value).slice(0,220));
        if(action==='brief') {
          assert.equal(value.stage,'audition');
          assert.deepEqual(value.matches.map(m=>m.ref),refs);
          assert.equal(value.estimate.frameSteps,0);
        } else if(action==='impact') assert.equal(value.nodeCount,Math.min(count,20));
        else {assert.equal(value.total,count);assert.equal(value.items[0].run,run(count-1));}
      }
      const firstMs=times.shift(),sort=times.slice().sort((a,b)=>a-b);
      console.log(JSON.stringify({count,action,firstMs,repeats,p50Ms:sort[Math.ceil(repeats*.5)-1],p95Ms:sort[Math.ceil(repeats*.95)-1],times}));
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(path.dirname(root)===temp && path.basename(root).startsWith('ruyi-benchmark-')) fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
});
