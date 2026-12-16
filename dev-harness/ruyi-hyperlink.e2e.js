'use strict';
// node dev-harness/ruyi-hyperlink.e2e.js [trusted registry root] [completed two-sample generation job]
// A live run composes the first two 60-frame SOMA masters into a fresh private engine job.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const hash = data => createHash('sha256').update(data).digest('hex');
const schema = 'ruyi.hyperlink.v1';
const fixtureId = 'c'.repeat(32);
const generated = 'd'.repeat(32);
function fixture() {
  const events = path.join(__dirname, 'events');
  const op = name => ({ name, inputSchema: { type:'object', properties:name === 'motion_compose'
    ? { idempotencyKey:{type:'string'}, expectedSources:{type:'object'} } : {} } });
  let active;
  require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
    const {id,method,params} = JSON.parse(line);
    if (!id) return;
    let result;
    if (method === 'initialize') result = {protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'ruyi-kimodo',version:'1.2.0'}};
    if (method === 'tools/list') result = {tools:['motion_compose','kimodo_status','kimodo_cancel'].map(op)};
    if (method === 'tools/call') {
      const { name, arguments:args } = params;
      fs.appendFileSync(events,name+'\n');
      assert(!('rlinkWait' in args));
      let value;
      if(name==='motion_compose'){
        const request=hash(schema+'/motion/'+args.idempotencyKey).slice(0,32);
        active = request;
        value={id:request,state:'running',stage:'queued'};
      } else if (name==='kimodo_cancel') {
        value={id:args.id,state:'cancelling'};
      } else {
        const job=args.id;
        const artifact = i => ({path:'jobs/'+job+'/'+i+'/motion.npz',type:'motion.clip',role:'master',frames:60,joints:77,fps:30,bytes:15,sha256:hash(i)});
        const artifacts = [artifact('01'),artifact('02')];
        value={id:job,state:'done',files:artifacts.map(x=>x.path),rlink:{schema,profile:'motion',artifacts,checks:[{name:'artifact_integrity',status:'passed'}],seams:[{startFrame:48,endExclusive:60}]}};
        if(job===fixtureId) delete value.rlink;
        if(job==='e'.repeat(32)) value={id:job,state:'failed',error:'fixture failed'};
        if(job==='f'.repeat(32)) value.rlink.artifacts[0].path='../not-allowed';
        if(job===active) active=null;
      }
      result={content:[{type:'text',text:JSON.stringify(value)}]};
    }
    console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
  });
}
if (process.argv[2] === '--fixture') fixture();
else main().then(()=>console.log('RUYI HYPERLINK E2E: ALL PASS')).catch(e=>{ console.error(e); process.exitCode=1; });
async function main(){
  const {releaseEnvironment}=require('./lib/release-checks');
  const {loadServerInternals}=require('./lib/server-internals');
  const parent=path.resolve(os.tmpdir()), root=fs.mkdtempSync(path.join(parent,'ruyi-rlink-'));
  const data=path.join(root,'data'), cwd=path.join(root,'project'), home=path.join(root,'home');
  for(const p of [data,cwd,home]) fs.mkdirSync(p);
  const registry=path.join(root,'registry'), components=path.join(registry,'components');
  fs.mkdirSync(components,{recursive:true});
  const live=process.argv[2];
  const component=path.join(components,'kimodo.json');
  if (live) fs.copyFileSync(path.resolve(live,'components','kimodo.json'),component);
  else {
    fs.copyFileSync(__filename,path.join(root,'fixture.cjs'));
    fs.writeFileSync(component,JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'1.2.0',name:'Test',
      run:{command:process.execPath,args:[path.join(root,'fixture.cjs'),'--fixture'],cwd:root}}));
  }
  Object.assign(process.env,releaseEnvironment(home,data),{ RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:components });
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({
    privacyModeV1:'off',desktopMcp:{enabled:false,autodetect:false},externalMcpServers:[],stewardEnabledV1:false,
    schedulerEnabledV1:false,autoImportMcpServers:false,defaultWorkspace:cwd
  }));
  function load() {return loadServerInternals(['readConfig','invokeAdaptiveMcpTool','toolCall','killAllMcpClients','normalizeMcpToolResult']);}
  let app=load();
  const ctx={workingDir:cwd,session:{id:'rlink-test',cwd,mcpServers:['toolbox-kimodo']},config:await app.readConfig()};
  const mcp=(name,args)=>app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__'+name,args,ctx);
  const inspect=(action,args={})=>app.toolCall('hyperlink',{action,...args},ctx);
  const check=r=>{assert.equal(r?.ok,true,JSON.stringify(r)?.slice(0,500));return r;};
  try {
    const normalize=app.normalizeMcpToolResult;
    assert.equal(normalize({structuredContent:{ok:false},content:[]}).ok,false);
    assert.equal(normalize({structuredContent:{state:'failed'},content:[]}).state,'failed');
    assert.equal(normalize({structuredContent:{state:'failed'},content:[{type:'text',text:'{"state":"done"}'}]}).ok,false);
    assert.deepEqual(normalize({structuredContent:[1,2],content:[]}).items,[1,2]);
    assert.equal(normalize({content:[{type:'text',text:'hello'}]}).text,'hello');
    const capabilities=check(await inspect('capabilities'));
    assert(capabilities.profiles.includes('motion'),JSON.stringify(capabilities));
    const reply=check(await mcp('kimodo_status',{id:process.argv[3]||generated}));
    assert.equal(reply.rlink?.state,'done',JSON.stringify(reply).slice(0,480));
    if (live && reply.rlink.legacy) {
      assert(reply.rlink.checks.every(c=>c.status==='not_verified'));
      console.log('PASS legacy: status receipt, unverified as required'); return;
    }
    const refs=reply.rlink.artifacts.filter(a=>a.type==='motion.clip').slice(0,2).map(a=>({ref:a.ref,startFrame:0,endFrame:60}));
    assert.equal(refs.length,2);
    assert.equal((await inspect('compose',{clips:refs,expectedFrames:107})).code,'rlink.duration');
    const plan=check(await inspect('compose',{clips:refs,expectedFrames:108}));
    assert.equal(Object.keys(plan.arguments.expectedSources).length,2);
    const done=check(await mcp('motion_compose',plan.arguments));
    assert.equal(done.state,'done',JSON.stringify(done).slice(0,440));
    assert.equal(done.rlink?.state,'done');
    assert.equal(done.rlink?.recorded,undefined);
    const run=done.rlink.run;
    if(live){
      assert.equal(done.rlink.delivery,'ue_package_only');
      assert.equal(done.rlink.artifacts.find(a=>a.type==='motion.clip').frames,108);
      assert(done.rlink.checks.some(c=>c.name==='ue_asset_reload' && c.status==='not_verified'));
    }
    const observe=check(await inspect('observe',{run}));
    assert.equal(observe.file_read.firstFrame,48);
    const selection={track:'take',expectedRevision:0,run,digest:done.rlink.digest,ref:done.rlink.artifacts.find(a=>a.role==='master').ref};
    // Local file_read in asset mode never needs a model or a network.
    fs.writeFileSync(path.join(cwd,'test.vtt'),'WEBVTT\n\n00:01.100 --> 00:01.400\nnot for storage\n');
    const subtitle=check(await app.toolCall('file_read',{path:'test.vtt',hyperlinkAsset:true},ctx)).rlink;
    assert.equal(subtitle.artifacts[0].type,'subtitle');
    assert(!JSON.stringify(subtitle).includes('not for storage'));
    const {ref:captions}=subtitle.artifacts[0];
    const layers=[{ref:captions,atMs:500,lane:'cc'}, {ref:selection.ref,atMs:0,dependsOn:[0]},
      {event:'beat',atMs:1700}];
    assert.equal((await app.toolCall('hyperlink_select',{...selection,layers:[{...layers[1],dependsOn:[0]}]},ctx)).code,'rlink.dependency');
    selection.layers=layers;
    const selections=await Promise.all([1,2].map(()=>app.toolCall('hyperlink_select',selection,ctx)));
    assert.equal(selections.filter(s=>s.ok).length,1,JSON.stringify(selections));
    assert(selections.some(s=>s.code==='rlink.conflict'));
    const timeline=check(await inspect('timeline',{track:'take',startMs:1600,endMs:1900}));
    assert.equal(timeline.events[0].event,'beat');
    assert.deepEqual(timeline.tracks[1].sourceFrames,[48,57]);
    assert.equal(timeline.tracks[0].cues[0].startMs,1600);
    assert.equal(timeline.tracks[1].seams[0].endMs,1900);
    const graph=check(await inspect('impact',{ref:captions}));
    assert(graph.edges.some(e=>e.kind==='editorial' && e.to===run));
    if(process.argv[4] && live) {
      const current=check(await inspect('graph',{run}));
      assert(current.upstream.includes(reply.rlink.run));
      const patch=check(await inspect('patch',{ref:refs[0].ref,startFrame:15,endFrame:45,prompt:'A person waves at a friend.'}));
      assert.equal(patch.arguments.expectedSources[patch.arguments.replaceRange.source],reply.rlink.artifacts.find(a=>a.ref===refs[0].ref).sha256);
      const alt=check(await mcp('kimodo_status',{id:process.argv[4]})).rlink;
      const replacement=alt.artifacts.find(a=>a.role==='master').ref;
      const plan2=check(await inspect('rebuild',{ref:refs[0].ref,replacement}));
      const task=plan2.tasks.find(s=>s.run===run);
      assert.equal(task.action,'recompose');
      const rebuilt=check(await mcp(task.tool,task.arguments));
      assert.equal(rebuilt.rlink.artifacts.find(a=>a.role==='master').frames,108);
      assert(rebuilt.rlink.sources.includes(task.arguments.clips[0].source));
      console.log('PASS real incremental replay',rebuilt.id);
    }
    if(!live){
      const submitted=check(await mcp('motion_compose',{...plan.arguments,rlinkWait:0}));
      assert.equal(submitted.pending,true);
      assert.equal(check(await mcp('kimodo_status',{id:submitted.id,rlinkWait:1})).state,'done');
      assert.equal(check(await mcp('kimodo_status',{id:fixtureId})).rlink.legacy,true);
      assert.equal((await mcp('kimodo_status',{id:'e'.repeat(32)})).ok,false);
      assert.equal((await mcp('kimodo_status',{id:'f'.repeat(32)})).ok,false);
      assert.equal(fs.readFileSync(path.join(root,'events'),'utf8').match(/^motion_compose$/gm).length,2);
    }
    app.killAllMcpClients();
    app=load();
    ctx.session.id='rlink-another';
    const current=check(await inspect('selected',{track:'take'}));
    assert.equal(current.run,run);
    assert.equal(check(await inspect('timeline',{track:'take'})).tracks[0].type,'subtitle');
    assert.equal(current.revision,1);
    assert.equal(current.ref,selection.ref);
    const previous={track:'take',expectedRevision:1,run:reply.rlink.run,digest:reply.rlink.digest,ref:refs[1].ref};
    assert.equal(check(await app.toolCall('hyperlink_select',previous,ctx)).revision,2);
    assert.equal(check(await inspect('selected',{track:'take',revision:1})).ref,selection.ref);
    assert.equal(check(await inspect('selected',{track:'take'})).ref,refs[1].ref);
    check(await inspect('compare',{run,other:reply.rlink.run}));
    const receipt=check(await inspect('inspect',{run})).receipt;
    assert.equal(receipt.digest,done.rlink.digest);
    ctx.session.mcpServers=[];
    assert.equal((await inspect('inspect',{run})).ok,false);
    ctx.session.mcpServers=['toolbox-kimodo'];
    ctx.workingDir=home;
    assert.equal((await inspect('inspect',{run})).ok,false);
    console.log('PASS',live?'installed engine':'stdio fixture',JSON.stringify({job:done.id,artifacts:receipt.artifacts.length,seams:receipt.seams,checks:receipt.checks}));
  } finally {
    app.killAllMcpClients();
    if (path.basename(root).startsWith('ruyi-rlink-') && path.dirname(root)===parent) {
      fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
    }
  }
}
