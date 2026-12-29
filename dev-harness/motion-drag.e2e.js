'use strict';
// Dragging a motion on its page, the side of the workbench (13cb): who may, what the helper is told, and what [Keep] asks of the engine.
//   The helper process and the engine are invented here. What the real helper computes: unit/motion-drag-engine.test.js.
require('./lib/self-isolate-home');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http'), crypto=require('node:crypto');
const {EventEmitter}=require('node:events'), {PassThrough}=require('node:stream');
const {loadServerInternals}=require('./lib/server-internals');
const {releaseEnvironment}=require('./lib/release-checks');
const {createRunner}=require('./lib/harness');
const suite=createRunner('MOTION DRAG'), {ok}=suite;
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const temp=path.resolve(os.tmpdir()), root=fs.mkdtempSync(path.join(temp,'ruyi-motion-drag-'));
const [home,cwd,registry,engine]=['home','work','components','engine'].map(f=>path.join(root,f));
for (const d of [home,cwd,registry,engine]) fs.mkdirSync(d);
Object.assign(process.env,releaseEnvironment(path.join(root,'profile'),home),{RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1',RUYI_HYPERLINK_JOB_CHECK_MS:'3600000'});
fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'2.1.0',run:{cwd:engine,command:process.execPath,args:['--version']}}));
const base={privacyModeV1:'off',toolbox:{autoDiscover:true},desktopMcp:{enabled:false,autodetect:false},autoImportMcpServers:false,externalMcpServers:[],stewardEnabledV1:false,
  schedulerEnabledV1:false,defaultWorkspace:cwd,permissionMode:'acceptEdits'};
const write=extra=>fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({...base,...extra}));
write();
const app=loadServerInternals(['handleApi','RUNTIME','createSession','loadSession','saveSession','readConfig','RuyiHyperLink','HyperLinkThreads','MotionDrag',
  'resolveExternalMcpServers','mcpEntryFingerprint','mcpClientFingerprints','mcpClients','flushWorkbenchLogs','WorkDataMaintenanceHooks']);
const server=http.createServer((req,res)=>app.handleApi(req,res,req.url).catch(()=>{res.writeHead(500);res.end();}));

// One finished motion of the engine, with what the case needs different.
function motion(id,{file='motion.npz',artifact={},operation='kimodo_generate',more=[]}={}) {
  const master='jobs/'+id+'/'+file, npz=Buffer.from('npz '+id), at=path.join(engine,'studio',master);
  fs.mkdirSync(path.dirname(at),{recursive:true}); fs.writeFileSync(at,npz);
  return {id,master,sha256:hash(npz),status:{ok:true,id,state:'done',files:[master],rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',operation,checks:[{name:'artifact_integrity',status:'passed'}],
    artifacts:[{path:master,role:'master',type:'motion.clip',frames:60,fps:30,joints:77,bytes:npz.length,sha256:hash(npz),...artifact},...more]}}};
}
// The helper: answers the four messages, and writes down what it was asked. `helpers.silent`: it hears and says nothing.
const helpers=[]; helpers.answer=()=>({}); helpers.silent=false;
function startHelper(run) {
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),pid:4242,exitCode:null,killed:false}), mine={run,asked:[],ended:false,child};
  const leave=()=>{ if (mine.ended) return; mine.ended=true; child.exitCode=0; child.emit('exit',0); child.emit('close',0); };
  child.kill=()=>{ child.killed=true; leave(); };
  child.stdin.on('finish',leave);
  const say=row=>child.stdout.write(JSON.stringify(row)+'\n');
  setImmediate(()=>say({id:0,ok:true,standin:true,engine:'2.1.0'}));
  let text='';
  child.stdin.on('data',part=>{ text+=part; let at; while ((at=text.indexOf('\n'))>=0) { const row=JSON.parse(text.slice(0,at)); text=text.slice(at+1); mine.asked.push(row); if (!helpers.silent) setImmediate(()=>say({id:row.id,ok:true,...helpers.answer(row)})); } });
  helpers.push(mine);
  return child;
}
const drags=[{part:'hips',frame:30,reach:15,position:[0,.8,1]},{part:'right-hand',frame:40,reach:10,position:[-.3,1.2,1.3]}];
const planOf=source=>rows=>({keyframe:rows.some(d=>d.part==='hips')?{base:{source,blendFrames:1},poses:[{frame:30,pelvis:{position:[0,.8,1]}}]}:null,
  compose:rows.some(d=>d.part!=='hips')?{clips:[{source}],targets:[{joint:'right-hand',frame:40,position:[-.3,1.2,1.3],falloffFrames:10}]}:null});

(async()=>{
  try {
    ok(typeof app.MotionDrag?.setHost==='function','D0 the module is there and its helper can be replaced');
    const serverId='toolbox-kimodo', config=await app.readConfig(), entry=app.resolveExternalMcpServers(config).find(s=>s.id===serverId), known={}, calls=[], fails=new Set();
    let jobs=0;
    const submit=(name,args)=>{
      const id=hash('ruyi.hyperlink.v1/motion/'+args.idempotencyKey).slice(0,32);
      calls.push({name,args});
      if (fails.has(name)) { known[id]={ok:true,id,state:'failed',error:'Out of memory.'}; return {ok:true,id,state:'running',stage:'queued'}; }
      if (!known[id]) { jobs++; known[id]=motion(id,{operation:name}).status; }
      return {ok:true,id,state:'running',stage:'queued'};
    };
    const properties={idempotencyKey:{type:'string'},expectedSources:{type:'object'}};
    const client={id:serverId,toolboxKimodo:true,tools:[...['motion_compose','motion_keyframe'].map(name=>({name,inputSchema:{type:'object',properties}})),{name:'kimodo_status',inputSchema:{type:'object',properties:{id:{type:'string'},wait:{type:'number'}}}}],
      callTool:async(name,args)=>name==='kimodo_status'?known[args.id]:submit(name,args)};
    app.mcpClients.set(serverId,client);
    app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
    app.RUNTIME.token=crypto.randomBytes(18).toString('hex');
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const post=async(body,headers={'x-wcw-token':app.RUNTIME.token})=>{ const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/hyperlink/drag',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}); return {status:res.status,...await res.json().catch(()=>({}))}; };
    const make=async(session,job)=>{ known[job.id]=job.status; const told=await app.RuyiHyperLink.call(client,{serverId,toolName:'kimodo_status'},{id:job.id},{session,config,workingDir:session.cwd,canPoll:()=>true}); return {ref:told.rlink.artifacts[0].ref,sha256:job.sha256}; };
    const change=async(id,patch)=>{ const session=await app.loadSession(id); Object.assign(session,patch); await app.saveSession(session); };
    app.MotionDrag.setHost({start:startHelper});
    const mine=await app.createSession({title:'mine',cwd}), one=motion('b2'.repeat(16)), take=await make(mine,one), sessionId=mine.id;
    const open=more=>post({sessionId,action:'open',...take,...more});

    /* ── who may ── */
    ok([401,403].includes((await post({sessionId,action:'open',...take},{})).status) && !helpers.length,'D1 without the token of the page nothing happens');
    ok((await open()).error?.code==='rlink.drag_engine' && !helpers.length,'D2 an engine without the two solvers is told apart, and nothing is started');
    for (const name of ['motion_edit.py','motion_keys_solve.py','motion_keys.py','compose.py']) fs.writeFileSync(path.join(engine,name),'');
    ok((await open({sha256:hash('other')})).error?.code==='rlink.stale' && (await open({ref:'rlink:'+'9'.repeat(32)+':0'})).error?.code==='rlink.stale','D3 a wrong digest or an unknown reference opens nothing');
    ok((await open({ref:'C:\\motion.npz'})).error?.code==='rlink.stale','D3b a path is no reference');
    await change(sessionId,{mcpServers:['another-server']});
    ok((await open()).error?.code==='rlink.limited' && !helpers.length,'D4 a thread that may only look at the works of the component cannot drag');
    await change(sessionId,{mcpServers:undefined});
    write({toolbox:{autoDiscover:true,disabled:['kimodo']}});
    ok((await open()).error?.code==='rlink.drag_none' && !helpers.length,'D5 without the engine the answer says that dragging needs it');
    write();
    for (const [code,name,spec] of [['rlink.drag_rate','24 pictures a second',{artifact:{fps:24}}],['rlink.drag_robot','a robot',{artifact:{joints:34}}],
      ['rlink.drag_person','one of several people',{file:'01/motion.npz',operation:'motion_scene',artifact:{performer:'guest'}}]]) {
      const odd=motion(hash(name).slice(0,32),spec);
      ok((await open(await make(mine,odd))).error?.code===code && !helpers.length,`D6 ${name}: ${code}`);
    }

    /* ── the helper ── */
    helpers.answer=row=>row.do==='open'?{frames:60,character:{joints:['Hips']},before:{slideMetres:.1}}:row.do==='plan'?planOf(one.master)(row.drags):{first:1,end:2,said:row.drags.length};
    const opened=await open(), helper=helpers[0];
    ok(opened.ok && opened.frames===60 && /^[a-f0-9]{32}$/.test(opened.drag) && opened.mayKeep===true,'D7 an open motion answers with what the engine sees and a number for this visit '+JSON.stringify(opened).slice(0,160));
    ok(helper.run.command===process.execPath && helper.run.cwd===engine && helper.asked[0].source===one.master && helper.asked[0].sha256===take.sha256 && Object.keys(helper.asked[0]).sort().join()==='do,id,sha256,source','D8 the helper gets the Python of the engine, the name inside the studio and the digest, no more');
    const again=await open();
    ok(again.drag===opened.drag && helpers.length===1,'D9 opening it once more uses the same helper');
    const say=(action,more)=>post({sessionId,action,drag:opened.drag,...more});
    const moved=await say('move',{drags:drags.map(d=>({...d,evil:'x',path:'C:/x'}))});
    ok(moved.ok && moved.said===2 && JSON.stringify(helper.asked.at(-1).drags)===JSON.stringify(drags),'D10 a move passes the known fields only');
    ok((await say('check',{drags})).mayKeep===true,'D10a a final check returns current permission');
    for (const bad of [[{...drags[0],part:'nose'}],[{...drags[0],scope:'forever'}],[{...drags[0],frame:-1}],[{...drags[0],reach:0}],[{...drags[0],position:[0,0]}],[{...drags[0],position:[0,'1',0]}],Array(25).fill(drags[0]),'x'])
      ok((await say('move',{drags:bad})).error?.code==='rlink.drag_list',`D11 refused: ${JSON.stringify(bad).slice(0,70)}`);
    const stranger=await app.createSession({title:'stranger',cwd});
    ok((await post({sessionId:stranger.id,action:'move',drag:opened.drag,drags})).error?.code==='rlink.drag_gone','D12 the number of a visit is of no use to another thread');
    ok((await say('move',{drag:'0'.repeat(32),drags})).error?.code==='rlink.drag_gone','D12b an unknown number says so, and the page opens it again');
    helpers.answer=()=>({ok:false,code:'long'});
    ok((await say('move',{drags})).error?.code==='rlink.drag_long','D13 what the helper refuses has words of its own');
    helpers.answer=()=>({ok:false,code:'swivel_budget'});
    const costly=await say('move',{drags});
    ok(costly.error?.code==='rlink.drag_list' && costly.error.params.reason==='swivel_budget' && !helper.ended,
      'D13a an excessive swivel request can be reduced without reopening the motion');
    helpers.answer=()=>({ok:false,code:'engine',error:'C:/secret/path broke'});
    const broke=await say('move',{drags});
    ok(broke.error?.code==='rlink.drag_failed' && !JSON.stringify(broke).includes('secret'),'D14 an error of the engine comes without its text');
    helpers.answer=row=>row.do==='open'?{frames:60}:row.do==='plan'?planOf(one.master)(row.drags):{first:1,end:2};

    /* ── keep ── */
    const key=n=>hash('keep'+n).slice(0,32), records=()=>fs.readdirSync(path.join(home,'hyperlink',hash(fs.realpathSync(cwd))));
    const ledger=()=>records().filter(name=>/^[a-f0-9]{32}\.json$/.test(name)).length, before=ledger();
    const operations=()=>records().filter(name=>name.startsWith('drag-')).length, prior=operations();
    const [kept,twice]=await Promise.all([say('keep',{drags,key:key(1)}),say('keep',{drags,key:key(1)})]);
    const [first,second]=calls;
    ok(kept.ok && /^rlink:[a-f0-9]{32}:0$/.test(kept.ref) && twice.ref===kept.ref && calls.length===2 && jobs===2,'D15 [Keep] makes one new version, also when it is pressed twice '+JSON.stringify([kept,calls.length,jobs]).slice(0,240));
    ok(first?.name==='motion_keyframe' && first.args.base.source===one.master && first.args.expectedSources[one.master]===take.sha256 && first.args.poses.length===1,'D16 the hips go to motion_keyframe, on the clip whose digest was checked');
    const between=known[hash('ruyi.hyperlink.v1/motion/'+first?.args.idempotencyKey).slice(0,32)]?.rlink.artifacts[0];
    ok(second?.name==='motion_compose' && second.args.clips[0].source===between?.path && second.args.expectedSources[between.path]===between.sha256 && second.args.targets[0].falloffFrames===10,'D17 hands and feet go to motion_compose, on what the first one made');
    ok(calls.every(c=>c.args.unreal===false && c.args.blender===false),'D18 files that the source did not have are not made');
    ok(ledger()===before+2 && !app.RuyiHyperLink.openJobs(sessionId).length && !app.HyperLinkThreads.heard(sessionId,99).some(row=>calls.some(c=>hash('ruyi.hyperlink.v1/motion/'+c.args.idempotencyKey).slice(0,32)===row.jobId)),'D19 the records are there, and the thread is not woken and told nothing: it was the person');
    ok(operations()===prior+1,'D19a one recovery record for both jobs and both presses');
    const library=()=>app.RuyiHyperLink.inspect({action:'library',series:true},{session:mine,workingDir:cwd,viewer:true,recheckProject:async()=>true},config);
    const shelf=await library();
    const versions=new Map(shelf.series?.map(v=>[v.ref,v.work?.from?.ref]));
    ok(versions.get(kept.ref)===take.ref && !shelf.series.some(v=>v.sha256===between.sha256) && calls.every(c=>!('rlinkWork' in c.args)),
      'D19c only the final step appears in the work history and links directly to the original');
    calls.length=0;
    await change(sessionId,{permissionMode:'plan'});
    ok((await say('check',{drags})).mayKeep===false,'D19b a final check sees permission removed since open');
    ok((await say('keep',{drags,key:key(2)})).error?.code==='rlink.drag_look' && !calls.length && (await open()).mayKeep===false,'D20 a thread that only looks keeps nothing, and the page knows it before');
    await change(sessionId,{permissionMode:'default'});
    ok((await say('keep',{drags:[drags[1]],key:key(3)})).ok && calls.map(c=>c.name).join()==='motion_compose','D21 where the thread would ask first, the click of the person is the answer');
    // The thread is told to only look while the first of two jobs runs: the second one is not begun.
    calls.length=0; const usual=client.callTool;
    client.callTool=async(name,args)=>{ if (name==='motion_keyframe') await change(sessionId,{permissionMode:'plan'}); return usual(name,args); };
    ok((await say('keep',{drags,key:key(8)})).state==='unknown' && calls.map(c=>c.name).join()==='motion_keyframe','D21b a right that is taken away in between holds at once');
    client.callTool=usual; await change(sessionId,{permissionMode:'default'});
    calls.length=0; fails.add('motion_compose');
    ok((await say('keep',{drags:[drags[1]],key:key(4)})).error?.code==='rlink.drag_unkept','D22 a job that fails is said to have failed');
    ok((await say('kept',{key:key(4)})).error?.code==='rlink.drag_unkept','D22a also to a page that was left and comes back');
    fails.clear();
    ok((await say('keep',{drags:[drags[1]],key:key(4)})).ok && new Set(calls.map(c=>c.args.idempotencyKey)).size===2,'D22b and it can be tried again: the same list, a new job');
    // Hips and a hand are two jobs. The first is reusable but never a work, even after a break.
    calls.length=0; fails.add('motion_compose'); let made=jobs;
    let middle, during;
    client.callTool=async(name,args)=>{
      if (name==='motion_compose') {
        middle=known[args.clips[0].source.split('/')[1]].rlink.artifacts[0];
        during=await library();
      }
      return usual(name,args);
    };
    ok((await say('keep',{drags,key:key(9)})).error?.code==='rlink.drag_half' && jobs===made+1,'D22c only the hips were done');
    client.callTool=usual;
    ok([during,await library()].every(view=>view?.series?.some(v=>v.ref===take.ref) && !view.series.some(v=>v.sha256===middle.sha256)),
      'D22c1 the intermediate work stays off the shelf during the chain and after failure');
    fails.clear();
    ok((await say('kept',{drags,key:key(9)})).error?.code==='rlink.drag_half' && calls.length===2,'D22c2 checking the partial result starts no job');
    const whole=await say('keep',{drags,key:key(9)}), hipsJobs=calls.filter(c=>c.name==='motion_keyframe').map(c=>c.args.idempotencyKey);
    ok(whole.ok && jobs===made+2 && hipsJobs.length===1 && new Set(hipsJobs).size===1,'D22d the next try makes the second job only '+JSON.stringify([whole.ok,jobs-made,hipsJobs.length]));
    ok(!(await library()).series.some(v=>v.sha256===middle.sha256),'D22d1 a status refresh on retry preserves the intermediate receipt flag');
    /* ── a page that is left while a version is made ── */
    calls.length=0; let go; const slow=new Promise(resolve=>go=resolve);
    client.callTool=async(name,args)=>{ if (name==='motion_compose') await slow; return usual(name,args); };
    const pressed=say('keep',{drags:[drags[1]],key:key(10)});
    while (!helper.asked.some((row,i,all)=>i>all.length-3 && row.do==='plan')) await new Promise(resolve=>setTimeout(resolve,10));
    const reopened=await open(), meanwhile=say('kept',{key:key(10)}), nothing=await say('kept',{key:key(11)}), more=say('keep',{drags:[drags[0]],key:key(12)});
    ok(reopened.drag===opened.drag && nothing.ok && nothing.none===true,'D22e of a key that nobody pressed nothing is known, and asking makes nothing');
    go(); const [there,same,after]=await Promise.all([pressed,meanwhile,more]);
    ok(there.ok && same.ref===there.ref && (await say('kept',{key:key(10)})).ref===there.ref && (await say('keep',{drags:[drags[1]],key:key(10)})).ref===there.ref && calls.filter(c=>c.name==='motion_compose').length===1,'D22f whoever comes back hears of the same version, while it is made and afterwards');
    ok(after.ok && after.ref!==there.ref,'D22g the list of another window waits for its turn and is kept too');
    ok((await post({sessionId:stranger.id,action:'kept',key:key(10)})).none===true,'D22h another thread hears nothing of it');
    client.callTool=usual;
    ok((await say('keep',{drags:[],key:key(6)})).error?.code==='rlink.drag_list' && (await say('keep',{drags,key:'x'})).error?.code==='rlink.drag_list','D23 nothing to keep, or no key: refused');
    fs.appendFileSync(path.join(engine,'studio',one.master),'!');
    calls.length=0;
    ok((await say('check',{drags})).error?.code==='rlink.stale','D23b the final check rejects a replaced source');
    const recovered=await post({sessionId,action:'kept',...take,drags,key:key(1)});
    ok(recovered.ref===kept.ref && recovered.steps===2 && !calls.length,'D23c the saved result survives a replaced source without another submission');
    ok((await say('keep',{drags,key:key(7)})).error?.code==='rlink.stale' && !calls.length,'D24 a file that changed meanwhile is not worked on');
    fs.writeFileSync(path.join(engine,'studio',one.master),'npz '+one.id);

    /* ── the end of a visit ── */
    write({toolbox:{autoDiscover:true,disabled:['kimodo']}});
    app.MotionDrag.setHost({lookAgainMs:0});
    await say('move',{drags}); await new Promise(resolve=>setTimeout(resolve,150));
    ok(helper.ended && (await say('move',{drags})).error?.code==='rlink.drag_gone','D25 when the component is switched off the helper ends');
    write(); app.MotionDrag.setHost({lookAgainMs:60000});
    const next=await open(), late=helpers.at(-1);
    ok(next.ok && next.drag!==opened.drag && helpers.length===2,'D26 a new visit gets a new helper');
    await open(); await post({sessionId,action:'close',drag:next.drag});
    ok(!late.ended && (await say('move',{drag:next.drag,drags})).ok,'D26b two windows use it: when one of them leaves, it stays');
    ok((await post({sessionId,action:'close',drag:next.drag})).ok && late.ended,'D27 when the last one leaves it ends');
    const busy=await open(), working=helpers.at(-1); let free; const held=new Promise(resolve=>free=resolve);
    client.callTool=async(name,args)=>{ if (name==='motion_compose') await held; return usual(name,args); };
    const last=say('keep',{drag:busy.drag,drags:[drags[1]],key:key(13)});
    while (!working.asked.some(row=>row.do==='plan')) await new Promise(resolve=>setTimeout(resolve,10));
    await say('close',{drag:busy.drag}); const stayed=!working.ended; free();
    ok(stayed && (await last).ok && working.ended,'D27b left while a version is made: it is made to the end, then the helper goes');
    client.callTool=usual;

    /* ── what goes along to Unreal ── */
    const extra=(file,type)=>({path:'jobs/'+'c7'.repeat(16)+'/'+file,role:'export',type,bytes:3,sha256:hash('abc')});
    const game=motion('c7'.repeat(16),{more:[extra('motion.ue.json','unreal.bundle'),extra('motion.glb','glb')]}), planned=root=>row=>row.do==='open'?{frames:60}:row.do==='plan'?{...planOf(game.master)(row.drags),rootMotion:root}:{first:1,end:2};
    for (const file of ['motion.ue.json','motion.glb']) fs.writeFileSync(path.join(engine,'studio/jobs',game.id,file),'abc');
    const clip=await open(await make(mine,game)); calls.length=0; helpers.answer=planned('pelvis');
    const inPlace=await say('keep',{drag:clip.drag,drags,key:key(14)});
    ok(inPlace.ok && !inPlace.ordinary && calls.length===2 && calls.every(c=>c.args.unreal===true && c.args.glb===true && c.args.rootMotion==='pelvis'),'D27c a clip that stays in place for Unreal is kept as one that does '+JSON.stringify([inPlace.error,calls.map(c=>[c.args.unreal,c.args.glb,c.args.rootMotion])]));
    calls.length=0; helpers.answer=planned('sideways');
    const unread=await say('keep',{drag:clip.drag,drags:[drags[1]],key:key(15)});
    ok(unread.ok && unread.ordinary===true && calls.length===1 && !('rootMotion' in calls[0].args),'D27d where its setting cannot be read, the page hears that the ordinary one was taken');
    await say('close',{drag:clip.drag});
    app.MotionDrag.setHost({idleMs:60});
    await open(); await new Promise(resolve=>setTimeout(resolve,250));
    ok(helpers.at(-1).ended,'D28 one that nobody asks ends by itself');
    app.MotionDrag.setHost({idleMs:60000,answerMs:80});
    const quiet=await open(); helpers.silent=true;
    ok((await post({sessionId,action:'move',drag:quiet.drag,drags})).error?.code==='rlink.drag_failed' && helpers.at(-1).ended,'D29 one that does not answer is ended, and the page hears it');
    helpers.silent=false; app.MotionDrag.setHost({answerMs:20000});
    helpers.answer=row=>row.do==='open'?{frames:60}:{first:1,end:2};
    const count=helpers.length, others=[];
    for (const n of [1,2,3]) others.push(await open(await make(mine,motion(hash('more'+n).slice(0,32)))));
    ok(others.every(o=>o.ok) && helpers.slice(count).filter(h=>!h.ended).length===2 && helpers[count].ended,'D30 at most two helpers live, the one that waited longest leaves');
    const lease=app.WorkDataMaintenanceHooks.begin();
    try { ok(helpers.every(h=>h.ended),'D31 maintenance ends idle helpers at once'); }
    finally { lease.resume(); }
  } catch (e) { suite.fail(e.stack || e.message); }
  finally {
    app.MotionDrag.endAll();
    server.closeAllConnections(); server.close();
    app.mcpClients.clear(); app.mcpClientFingerprints.clear();
    await app.flushWorkbenchLogs();
    if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-motion-drag-')) fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
    suite.done();
  }
})();
