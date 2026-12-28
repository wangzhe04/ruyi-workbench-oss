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
const slowJob = 'a1'.repeat(16); // its status call honours the engine's own `wait` before answering
function fixture() {
  const events = path.join(__dirname, 'events');
  const op = name => ({ name, inputSchema: { type:'object', properties:name === 'motion_compose'
    ? { idempotencyKey:{type:'string'}, expectedSources:{type:'object'} } : {} } });
  let active, worker;
  const held = new Set(); // jobs submitted with hold:true never finish
  require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
    const {id,method,params} = JSON.parse(line);
    if (!id) return;
    let result;
    if (method === 'initialize') {
      // Like the toolbox engine (plugin.py), GPU workers are ordinary children of the MCP server.
      // This one ends itself once its engine is gone, so a killed engine tree is observable.
      if (!worker) {
        worker = require('node:child_process').spawn(process.execPath, ['-e',
          'setInterval(()=>{try{process.kill(' + process.pid + ',0)}catch{process.exit()}},200)'],
          { stdio:'ignore', windowsHide:true, cwd:require('node:os').tmpdir() });
        fs.writeFileSync(path.join(__dirname,'worker.pid'), String(worker.pid));
      }
      fs.appendFileSync(events,'initialize\n');
      result = {protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'ruyi-kimodo',version:'1.2.0'}};
    }
    if (method === 'tools/list') result = {tools:['motion_compose','kimodo_status','kimodo_cancel','motion_plan'].map(op)};
    if (method === 'tools/call') {
      const { name, arguments:args } = params;
      fs.appendFileSync(events,name+'\n');
      assert(!('rlinkWait' in args));
      let value;
      if(name==='motion_plan') value={ready:false};
      else if(name==='motion_compose'){
        const request=hash(schema+'/motion/'+args.idempotencyKey).slice(0,32);
        active = request;
        if (args.hold) held.add(request);
        value={id:request,state:'running',stage:'queued'};
      } else if (name==='kimodo_cancel') {
        value={id:args.id,state:'cancelling'};
      } else if (held.has(args.id)) {
        value={id:args.id,state:'running',stage:'exporting'};
      } else if (args.id===slowJob) {
        const reply={jsonrpc:'2.0',id,result:{content:[{type:'text',text:JSON.stringify({id:slowJob,state:'running',stage:'exporting'})}]}};
        setTimeout(()=>console.log(JSON.stringify(reply)), Math.round((Number(args.wait)||0)*1000));
        return;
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
  const {startFakeProvider,textFrames,toolCallFrames}=require('./lib/fake-openai-provider');
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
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
  // A scripted model drives the default (auto) tool loading: Motion Engine tools are reached
  // through the tool_invoke_exec proxy. Each scenario sets the call it makes (identically, `times` times).
  let proxied;
  const fake = live ? null : await startFakeProvider({ handler(request) {
    const answered = request.messages.filter(m => m.role === 'tool').length;
    if (!request.stream || !proxied || answered >= (proxied.times || 1)) return textFrames('The job is still running.');
    return toolCallFrames('tool_invoke_exec', { name:'toolbox_kimodo__' + proxied.name, arguments:proxied.arguments },
      proxied.times ? proxied.id + '_' + answered : proxied.id);
  } });
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({
    privacyModeV1:'off',desktopMcp:{enabled:false,autodetect:false},externalMcpServers:[],stewardEnabledV1:false,
    schedulerEnabledV1:false,autoImportMcpServers:false,defaultWorkspace:cwd,
    ...(fake ? { providers:[{ id:'fixture', label:'Fixture', type:'openai-compat', baseUrl:fake.url, apiKey:'synthetic', model:'fake-model' }],
      activeProvider:'fixture', permissionMode:'bypass', toolLoadingMode:'auto', includeWorkbenchMcp:false, autoImportClaudeCodeMcp:false } : {})
  }));
  function load() {return loadServerInternals(['readConfig','invokeAdaptiveMcpTool','toolCall','killAllMcpClients','normalizeMcpToolResult',
    'createSession','runSessionTurn','steerSessionCore','inferToolResources','acquireToolResourceLease','releaseResourceLease','turnSettlers','mcpClients']);}
  let app=load();
  const ctx={workingDir:cwd,session:{id:'rlink-test',cwd,mcpServers:['toolbox-kimodo']},config:await app.readConfig()};
  // A main turn in default (auto) tool loading waits on a job that never finishes, through
  // tool_invoke_exec. The wait holds no compute slot: a sibling agent group still reads
  // and writes the same workspace, an interrupting steer ends the wait, and polling stops.
  async function proxiedWait(server, plan) {
    const events = path.join(root,'events'), polls = () => (fs.readFileSync(events,'utf8').match(/^kimodo_status$/gm) || []).length;
    const notes = path.join(cwd,'notes.txt');
    fs.writeFileSync(notes,'sibling');
    proxied = { name:'motion_compose', id:'hold_1',
      arguments:{ ...plan, idempotencyKey:require('node:crypto').randomBytes(16).toString('hex'), hold:true, rlinkWait:120 } };
    const seen = [];
    const session = await server.createSession({ title:'HyperLink proxy wait', cwd });
    const before = polls();
    const turn = server.runSessionTurn({ sessionId:session.id, message:'Compose the selected motion.', cwd, source:'http', onEvent:e=>seen.push(e) });
    for (let i = 0; polls() < before + 2; i++) {
      assert(i < 400, 'the proxied job started waiting: ' + JSON.stringify(seen.map(e => [e.type, e.name || e.error || e.message || e.content]).slice(-12)).slice(0, 1600));
      await sleep(50);
    }
    const leaseWithin = async (name, args, tier, ms) => {
      const pending = server.acquireToolResourceLease('rlink-sibling:node', server.inferToolResources(name, args, null, cwd, tier), null, () => {});
      const token = await Promise.race([pending, sleep(ms).then(() => null)]);
      if (token === null) pending.then(server.releaseResourceLease, () => {});
      else server.releaseResourceLease(token);
      return token !== null;
    };
    assert(await leaseWithin('file_read', { path:notes }, 'read', 4000), 'sibling file_read is not blocked by the wait');
    assert(await leaseWithin('file_write', { path:notes, content:'x' }, 'edit', 4000), 'sibling file_write is not blocked by the wait');
    assert(await leaseWithin('motion_build', { path:notes, dest:path.join(cwd,'motions') }, 'exec', 1500), 'CPU reference work proceeds during an engine wait');
    const steer = await server.steerSessionCore({ sessionId:session.id, text:'Stop waiting and report the job.', mode:'interrupt' });
    assert.equal(steer.body?.ok, true, JSON.stringify(steer));
    const settled = await Promise.race([turn, sleep(30000).then(() => 'timeout')]);
    assert.notEqual(settled, 'timeout', 'an interrupting steer ends the HyperLink wait');
    assert.equal(settled.result?.ok, true, JSON.stringify(settled.result)?.slice(0,400));
    const reply = seen.find(e => e.type === 'tool_result' && e.id === 'hold_1')?.content;
    assert.equal(reply?.pending, true, JSON.stringify(reply)?.slice(0,400));
    assert.equal(reply.rlink.reason, 'interrupted');
    assert.deepEqual(reply.rlink.resume, { tool:'kimodo_status', id:reply.id, rlinkWait:120 });
    const after = polls();
    await sleep(2000);
    assert.equal(polls(), after, 'no status polling continues after the wait ended');
    console.log('PASS proxied HyperLink wait holds no workspace lease and ends on steer');
  }
  // A steer that lands while a Motion Engine RPC is still in flight (here the engine's own 10 s status
  // wait) only stops waiting for the answer: the engine and its worker children keep running, nothing is
  // cancelled, and the model gets the job ID to resume.
  async function steerDuringRpc(server) {
    const events = path.join(root,'events'), count = name => (fs.readFileSync(events,'utf8').match(new RegExp('^'+name+'$','gm')) || []).length;
    const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
    proxied = { name:'kimodo_status', id:'slow_1', arguments:{ id:slowJob, wait:10 } };
    const seen = [], before = count('kimodo_status');
    const session = await server.createSession({ title:'HyperLink in-flight steer', cwd });
    const started = Date.now();
    const turn = server.runSessionTurn({ sessionId:session.id, message:'Check the slow job.', cwd, source:'http', onEvent:e=>seen.push(e) });
    for (let i = 0; count('kimodo_status') <= before; i++) {
      assert(i < 400, 'the status call reached the engine: ' + JSON.stringify(seen.map(e => [e.type, e.name || e.error || e.content]).slice(-12)).slice(0, 1600));
      await sleep(50);
    }
    const workerPid = Number(fs.readFileSync(path.join(root,'worker.pid'),'utf8')), engines = count('initialize');
    const engine = server.mcpClients.get('toolbox-kimodo');
    assert(engine && !engine.dead && alive(workerPid), 'engine and worker run before the steer');
    await sleep(300);
    const steer = await server.steerSessionCore({ sessionId:session.id, text:'Never mind, wait for my next message.', mode:'interrupt' });
    assert.equal(steer.body?.ok, true, JSON.stringify(steer));
    const settled = await Promise.race([turn, sleep(30000).then(() => 'timeout')]);
    assert.notEqual(settled, 'timeout');
    assert(Date.now() - started < 9_000, 'the steer ended the call before the engine answered');
    const reply = seen.find(e => e.type === 'tool_result' && e.id === 'slow_1')?.content;
    assert.equal(reply?.code, 'rlink.interrupted', JSON.stringify(reply)?.slice(0,400));
    assert.equal(reply.id, slowJob);
    assert.equal(reply.pending, true);
    assert.deepEqual(reply.rlink.resume, { tool:'kimodo_status', id:slowJob, rlinkWait:120 });
    // Aborting the RPC would have marked the client dead at once and queued a kill of its whole tree.
    assert.equal(engine.dead, false, 'the steer never ends the engine process tree or its running jobs');
    assert.equal(server.mcpClients.get('toolbox-kimodo'), engine);
    await sleep(1500);
    assert(alive(workerPid), 'the engine worker keeps running');
    assert.equal(count('kimodo_cancel'), 0, 'nothing was cancelled');
    proxied = null;
    // The same engine process answers the next call: no reconnect was needed.
    assert.equal((await server.invokeAdaptiveMcpTool('exec','toolbox_kimodo__kimodo_status',{id:generated},ctx)).state, 'done');
    assert.equal(count('initialize'), engines, 'the engine was not restarted');
    console.log('PASS a steer during an in-flight Motion Engine RPC keeps the engine and its workers running');
  }
  // Identical resumes are throttled polling only while each really waits in the call; resumes that
  // return at once (here a finished job) still trip the identical-call guard on the 5th call.
  async function resumeLoopGuard(server, held) {
    const turnOf = async (id, times) => {
      proxied = { name:'kimodo_status', id:'loop', times, arguments:{ id, rlinkWait:1 } };
      const seen = [], session = await server.createSession({ title:'HyperLink resume loop', cwd });
      const turn = await server.runSessionTurn({ sessionId:session.id, message:'Keep checking the job.', cwd, source:'http', onEvent:e=>seen.push(e) });
      assert.equal(turn.result?.ok, true, JSON.stringify(turn.result)?.slice(0,300));
      return seen.filter(e => e.type === 'tool_result' && String(e.id).startsWith('loop_')).map(e => e.content);
    };
    const repeated = text => /相同调用/.test(String(text || ''));
    const waited = await turnOf(held, 6);
    assert.equal(waited.length, 6);
    assert(waited.every(r => r.pending === true && r.rlink?.reason === 'wait_budget' && !r.loopAborted && !repeated(r.loopWarning)),
      JSON.stringify(waited.map(r => [r.rlink?.reason, r.loopAborted, r.loopWarning])));
    const immediate = await turnOf(generated, 5);
    assert.equal(immediate.length, 5);
    assert(immediate.slice(0, 4).every(r => r.state === 'done' && !r.loopAborted), JSON.stringify(immediate).slice(0, 600));
    assert(repeated(immediate[2].loopWarning), 'the 3rd identical immediate resume is warned');
    assert.equal(immediate[4].loopAborted, true, 'the 5th identical immediate resume is refused');
    proxied = null;
    console.log('PASS only resumes that really wait in the call are exempt from the identical-call guard');
  }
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
    const masters=reply.rlink.artifacts.filter(a=>a.type==='motion.clip');
    const target=live && process.argv[5] ? masters[Number(process.argv[5])-1] : masters[0];
    assert(target,'Missing requested master');
    const refs=[target,...masters.filter(a=>a!==target)].slice(0,2).map(a=>({ref:a.ref,startFrame:0,endFrame:60}));
    if (live && process.argv[5]) {
      assert.equal(reply.rlink.quality.acceptedCount,4);
      assert.deepEqual(masters.map(m=>m.batch),[1,1,1,2]);
      const preview=reply.rlink.artifacts.find(a=>a.role==='preview');
      assert.equal(preview.sourceSha256,target.sha256);
      assert.equal(preview.candidate,target.candidate);
      assert.equal(preview.frameAligned,true);
    }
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
    const library=check(await inspect('library',{run}));
    assert(library.items.some(a=>a.sha256===done.rlink.artifacts.find(x=>x.role==='master').sha256));
    assert.deepEqual(observe.windows[0],observe.file_read);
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
    assert.equal(check(await inspect('tracks')).tracks.find(t=>t.track==='take').revision,1);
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
      let chain;
      if (process.argv[5]) {
        const render=async clips=>check(await mcp('motion_compose',check(await inspect('compose',{clips,unreal:false})).arguments)).rlink;
        const branch=await render([{ref:target.ref,startFrame:0,endFrame:15}]);
        const child=await render([{ref:selection.ref,startFrame:0,endFrame:60},refs[1]]);
        const saved=check(await app.toolCall('hyperlink_select',{track:'chain',expectedRevision:0,planFrom:target.ref,ref:replacement,
          run:alt.run,digest:alt.digest},ctx)).plan;
        const parent=saved.nodes.find(n=>n.run===run);
        assert.equal(saved.state,'ready',JSON.stringify(saved).slice(0,700));
        assert.equal(parent.arguments.idempotencyKey,task.arguments.idempotencyKey);
        assert.equal(saved.nodes.find(n=>n.run===child.run).state,'waiting');
        const side=saved.nodes.find(n=>n.run===branch.run);
        assert.equal(side.reason,'unverified');
        check(await mcp(side.resume.tool,{id:side.resume.id}));
        chain={planId:saved.id,child:child.run,branch:branch.run};
      }
      const rebuilt=check(await mcp(task.tool,task.arguments));
      assert.equal(rebuilt.rlink.artifacts.find(a=>a.role==='master').frames,108);
      assert(rebuilt.rlink.sources.includes(task.arguments.clips[0].source));
      console.log('PASS real incremental replay',rebuilt.id);
      if (chain) {
        app.killAllMcpClients();
        app=load();
        const progress=()=>inspect('plan',{planId:chain.planId}).then(check).then(r=>r.plan);
        const resumed=await progress();
        assert.equal(resumed.nodes.find(n=>n.run===chain.branch).state,'reuse');
        const parent=resumed.nodes.find(n=>n.run===run);
        assert.equal(parent.state,'done',JSON.stringify(parent));
        assert.equal(parent.resultRun,rebuilt.rlink.run);
        const next=resumed.nodes.find(n=>n.run===chain.child);
        assert.equal(next.state,'ready');
        assert.equal(next.arguments.clips[0].source,rebuilt.rlink.artifacts.find(a=>a.role==='master').path);
        const final=check(await mcp(next.tool,next.arguments));
        assert.equal(final.rlink.run,next.resultRun);
        assert.equal((await progress()).state,'done');
        assert.equal(check(await inspect('selected',{track:'chain'})).revision,0);
        console.log('PASS resumed verified chain, 1 cached branch and no track writes',final.id);
      }
    }
    if(!live){
      const submitted=check(await mcp('motion_compose',{...plan.arguments,rlinkWait:0}));
      assert.equal(submitted.pending,true);
      assert.equal(check(await mcp('kimodo_status',{id:submitted.id,rlinkWait:1})).state,'done');
      assert.equal(check(await mcp('kimodo_status',{id:fixtureId})).rlink.legacy,true);
      // Planning is a read for the registered component. A submission never is.
      const read=name=>app.invokeAdaptiveMcpTool('read','toolbox_kimodo__'+name,{poses:[]},ctx);
      assert.equal((await read('motion_plan')).ready,false);
      assert.equal((await read('motion_compose')).code,'tier-mismatch');
      assert.equal((await mcp('kimodo_status',{id:'e'.repeat(32)})).ok,false);
      assert.equal((await mcp('kimodo_status',{id:'f'.repeat(32)})).ok,false);
      assert.equal(fs.readFileSync(path.join(root,'events'),'utf8').match(/^motion_compose$/gm).length,2);
      // The proxy route rechecks the session's execution authority at every wait boundary, like the
      // direct route: authority revoked after the first status poll ends the wait there.
      const count=name=>(fs.readFileSync(path.join(root,'events'),'utf8').match(new RegExp('^'+name+'$','gm'))||[]).length;
      const statusBefore=count('kimodo_status'), started=Date.now();
      const revokedOwner={authority:{async revalidate(){},assertCurrent(){
        if(count('kimodo_status')>statusBefore) throw Object.assign(Error('execution authority revoked'),{code:'execution_revoked'});
      }}};
      app.turnSettlers.set(ctx.session.id,revokedOwner);   // the owner of this session's current turn
      const refused=await app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__motion_compose',
        {...plan.arguments,idempotencyKey:'9'.repeat(32),hold:true,rlinkWait:20},{...ctx,sessionId:ctx.session.id,executionOwner:revokedOwner})
        .finally(()=>app.turnSettlers.delete(ctx.session.id));
      assert.equal(refused.ok,false,JSON.stringify(refused).slice(0,300));
      assert.match(String(refused.error),/revoked/);
      assert(Date.now()-started<15000,'a revoked wait ends at the next boundary, not at its budget');
      assert.equal(count('motion_compose'),3);
      const polledAfterRevoke=count('kimodo_status');
      await sleep(1500);
      assert.equal(count('kimodo_status'),polledAfterRevoke,'no polling continues after revocation');
      await proxiedWait(app, plan.arguments);
      await steerDuringRpc(app);
      await resumeLoopGuard(app, hash(schema+'/motion/'+'9'.repeat(32)).slice(0,32));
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
    console.log('RUYI HYPERLINK E2E: ALL PASS');
  } catch (error) {
    console.error(error);   // reported before cleanup can mask it
    throw error;
  } finally {
    app.killAllMcpClients();
    await fake?.close();
    if (path.basename(root).startsWith('ruyi-rlink-') && path.dirname(root)===parent) {
      await fs.promises.rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:250});   // the sync form holds up this process, which still lets go of files
    }
  }
}
