'use strict';
require('../lib/self-isolate-home');
const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {releaseEnvironment} = require('../lib/release-checks');
const {loadServerInternals} = require('../lib/server-internals');

// Real project ledgers and selection APIs. The local client returns deterministic
// fixture metadata, including previews with deliberately identical file bytes.
const temp=fs.realpathSync.native(os.tmpdir()), root=fs.mkdtempSync(path.join(temp,'rlink-portable-'));
const data=path.join(root,'data'), registry=path.join(root,'components');
for (const dir of [data,registry]) fs.mkdirSync(dir);
Object.assign(process.env,releaseEnvironment(path.join(root,'home'),data),{
  RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1'
});
const config={privacyModeV1:'off',toolbox:{autoDiscover:true,disabled:[]},
  desktopMcp:{enabled:false,autodetect:false},externalMcpServers:[],autoImportMcpServers:false};
fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({
  schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',run:{cwd:root,command:process.execPath,args:['--version']}
}));
const app=loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpClients',
  'mcpClientFingerprints','mcpEntryFingerprint','flushWorkbenchLogs']);
const link=app.RuyiHyperLink, serverId='toolbox-kimodo';
const entry=app.resolveExternalMcpServers(config).find(e=>e.id===serverId);
const jobs=new Map();
const client={id:serverId,toolboxKimodo:true,tools:[{name:'kimodo_status'}],
  async callTool(tool,{id}) { assert.equal(tool,'kimodo_status'); return structuredClone(jobs.get(id)); }};
app.mcpClients.set(serverId,client);
app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
after(async()=>{
  app.mcpClients.delete(serverId);
  app.mcpClientFingerprints.delete(serverId);
  await app.flushWorkbenchLogs();
  if (path.dirname(root)===temp && path.basename(root).startsWith('rlink-portable-') && fs.realpathSync.native(root)===root)
    fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
});

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const jobId=()=>crypto.randomBytes(16).toString('hex');
const bytes=Buffer.from('isolated preview digest fixture');
function project() {
  const cwd=fs.mkdtempSync(path.join(root,'project-'));
  return {workingDir:cwd,session:{id:jobId(),cwd,mcpServers:[serverId]},config,canPoll:()=>true};
}
const read=(ctx,action,args={})=>link.inspect({action,track:'cut',...args},ctx,config);
const write=(ctx,args)=>link.inspect({track:'cut',expectedRevision:0,...args},ctx,config,true);
const status=(ctx,id)=>link.call(client,{serverId,toolName:'kimodo_status'},{id},ctx);
async function record(ctx,id,operation,artifacts,extra={}) {
  jobs.set(id,{id,ok:true,state:'done',files:artifacts.map(a=>a.path),rlink:{
    schema:'ruyi.hyperlink.v1',profile:'motion',operation,artifacts,
    checks:[{name:'artifact_integrity',status:'passed'}],...extra}});
  const result=await status(ctx,id);
  assert.equal(result.ok,true);
  return result.rlink;
}
function preview(id,master) {
  const file='motions/'+id+'/review.mp4', dest=path.join(root,'studio',file);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest,bytes,{flag:'wx'});
  return {path:file,type:'video',role:'preview',candidate:master.candidate,sha256:sha(bytes),bytes:bytes.length,
    frames:60,fps:30,joints:15,sourceSha256:master.sha256,sourceStart:0,sourceEnd:60,sourceFps:30,frameAligned:true};
}
async function generated(ctx,names=['walk'],automatic=0) {
  const id=jobId(), clips=names.map((name,i)=>({candidate:i+1,path:'jobs/'+id+'/0'+(i+1)+'/motion.npz',
    type:'motion.clip',role:'master',frames:60,fps:30,joints:77,bytes:100,sha256:sha(name),fidelity:'generated'}));
  if (automatic) clips.push(preview(id,clips[automatic-1]));
  return record(ctx,id,'kimodo_generate',clips);
}
async function reviewed(ctx,clip) {
  const id=jobId();
  return record(ctx,id,'kimodo_review',[preview(id,clip)],{sources:[clip.path],sourceHashes:{[clip.path]:clip.sha256}});
}
async function exportLayers(ctx,row,first,...other) {
  const ref=first.ref,layers=[first,...other].map(item=>({ref:item.ref,atMs:0}));
  const r=await write(ctx,{run:row.run,digest:row.digest,ref,layers});
  assert.equal(r.revision,1);
  const result=await read(ctx,'export');
  assert.equal(result.ok,true);
  return JSON.parse(JSON.stringify(result.manifest));
}
function resign(manifest,change) {
  const {checksum,...data}=structuredClone(manifest);
  change(data);
  const ordered=v=>Array.isArray(v)?v.map(ordered):v && typeof v==='object'?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
  return {...data,checksum:sha(JSON.stringify(ordered(data)))};
}
const legacy=m=>resign(m,data=>{for (const item of data.assets) {delete item.sourceKey;delete item.candidate;}});

test('an orphan review never attaches to equal bytes from a different candidate or an unrelated job',async()=>{
  const from=project(), to=project();
  const a=await generated(from), film=await reviewed(from,a.artifacts[0]);
  const manifest=await exportLayers(from,a,a.artifacts[0],film.artifacts[0]);
  assert.equal(manifest.assets[0].candidate,1);
  assert.equal(manifest.assets[1].sourceKey,'a1');
  const b=await generated(to,['other','walk']);
  await status(to,film.jobId);
  const check=bindings=>read(to,'rebind',{manifest,bindings});
  assert.equal((await check()).ready,false);
  assert.equal((await check({a1:b.artifacts[1].ref})).code,'rlink.binding');
  const c=await generated(to);
  assert.equal((await check()).ready,false);
  assert.equal((await check({a2:film.artifacts[0].ref})).code,'rlink.binding');
  const correct=await reviewed(to,c.artifacts[0]), view=await check();
  assert.equal(view.ready,true);
  assert.deepEqual(view.items.map(i=>i.ref),[c.artifacts[0].ref,correct.artifacts[0].ref]);
  assert.deepEqual(await link.preview(correct.artifacts[0],to,config),bytes);
  assert.equal((await write(to,{...view.selection,manifest})).revision,1);
  assert.deepEqual((await read(to,'timeline')).tracks.map(t=>t.ref),view.items.map(i=>i.ref));
});

test('automatic review-only timelines carry a parent proof without adding a visible layer',async()=>{
  const from=project(),to=project();
  const a=await generated(from,['walk','walk'],2), b=await generated(to,['walk','walk'],2);
  const manifest=await exportLayers(from,a,a.artifacts[2]);
  assert.equal(manifest.layers.length,1);
  assert.equal(manifest.assets.length,2);
  assert.equal(manifest.assets[0].sourceKey,'a2');
  assert.equal(manifest.assets[1].candidate,2);
  const view=await read(to,'rebind',{manifest});
  assert.equal(view.ready,true);
  assert.deepEqual(view.items.map(i=>i.ref),[b.artifacts[2].ref,b.artifacts[1].ref]);
  assert.equal((await write(to,{...view.selection,manifest})).revision,1);
  assert.equal((await read(to,'timeline')).tracks.length,1);
  const restricted={...to,session:{...to.session,mcpServers:[]}};
  assert.equal((await read(restricted,'rebind',{manifest})).ready,false);
  assert.equal((await read(to,'rebind',{manifest:legacy(manifest)})).ok,false);
});

test('explicit choices preserve the producer link and saving rechecks every selected file',async()=>{
  const from=project(),to=project();
  const a=await generated(from), film=await reviewed(from,a.artifacts[0]);
  const manifest=await exportLayers(from,a,a.artifacts[0],film.artifacts[0]);
  const b=await generated(to),c=await generated(to);
  const v=await reviewed(to,b.artifacts[0]),w=await reviewed(to,c.artifacts[0]);
  const req=bindings=>read(to,'rebind',{manifest,bindings});
  assert.equal((await req()).ready,false);
  const pair={a1:b.artifacts[0].ref,a2:v.artifacts[0].ref};
  assert.equal((await req({...pair,a2:w.artifacts[0].ref})).code,'rlink.binding');
  const view=await req({a1:pair.a1});
  assert.equal(view.ready,true);
  assert.equal(view.items[1].ref,pair.a2);
  jobs.set(v.jobId,{ok:true,state:'failed',id:v.jobId,code:'motion.artifact_changed'});
  assert.equal((await status(to,v.jobId)).ok,false);
  assert.equal((await write(to,{...view.selection,manifest,bindings:pair})).code,'rlink.binding');
  assert.equal((await read(to,'selected')).revision,0);
});

test('v1 selections retain ordinary clips and same-job proof, with no guessed legacy review pair',async()=>{
  const from=project(),to=project(),other=project();
  const a=await generated(from),film=await reviewed(from,a.artifacts[0]);
  const manifest=await exportLayers(from,a,a.artifacts[0],film.artifacts[0]);
  await status(to,a.jobId);
  await status(to,film.jobId);
  const old=legacy(manifest);
  assert.equal((await read(to,'rebind',{manifest:old})).ready,true);
  const b=await generated(other);
  await reviewed(other,b.artifacts[0]);
  assert.equal((await read(other,'rebind',{manifest:old})).ok,false);
  const single=resign(old,m=>{m.assets.pop();m.layers.pop();});
  assert.equal((await read(other,'rebind',{manifest:single})).ready,true);
  for (const change of [m=>{m.assets[0].candidate=0;},m=>{m.assets[1].candidate=2;},
    m=>{m.assets[1].sourceKey='a2';},m=>{m.assets[1].sourceKey='a3';},m=>{m.assets[0].sourceKey='a2';}]) {
    const corrupt=resign(manifest,change);
    assert.equal((await read(other,'rebind',{manifest:corrupt})).code,'rlink.manifest');
  }
});
