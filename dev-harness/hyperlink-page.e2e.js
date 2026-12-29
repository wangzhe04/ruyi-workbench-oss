'use strict';
// The HyperLink window of a person (13bq; 155, 3.2): what may be SEEN is more than what the thread may CALL.
//   A  A thread that may only use other MCP servers sees the works that exist, and the component hears nothing of it.
//   B  A thread that changed its folder still shows its own works of the old one, and nobody else's.
//   Models, other switches that hide, and every action that does something are as before.
require('./lib/self-isolate-home');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http');
const crypto=require('node:crypto');
const {loadServerInternals}=require('./lib/server-internals');
const {releaseEnvironment}=require('./lib/release-checks');
const {createRunner}=require('./lib/harness');
const {video}=require('./lib/reference-media-fixtures');
const suite=createRunner('HYPERLINK PAGE'), {ok}=suite;
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const temp=path.resolve(os.tmpdir()), root=fs.mkdtempSync(path.join(temp,'ruyi-rlink-page-'));
const [home,cwd,moved,registry,engine]=['home','work','moved','components','engine'].map(f=>path.join(root,f));
for (const d of [home,cwd,moved,registry,engine]) fs.mkdirSync(d);
Object.assign(process.env,releaseEnvironment(path.join(root,'profile'),home),{RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1',
  RUYI_HYPERLINK_STALE_MS:'1',RUYI_HYPERLINK_ASK_AGAIN_MS:'1',   // a job counts as silent at once
  RUYI_HYPERLINK_JOB_CHECK_MS:'3600000'});   // calls are counted here: the server itself asks for no running job meanwhile
fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',run:{cwd:engine,command:process.execPath,args:['--version']}}));
const configFile=path.join(home,'config.json');
const base={privacyModeV1:'off',toolbox:{autoDiscover:true},desktopMcp:{enabled:false,autodetect:false},autoImportMcpServers:false,externalMcpServers:[],stewardEnabledV1:false,
  schedulerEnabledV1:false,defaultWorkspace:cwd,permissionMode:'acceptEdits'};
const write=extra=>fs.writeFileSync(configFile,JSON.stringify({...base,...extra}));
write();
const app=loadServerInternals(['handleApi','RUNTIME','createSession','loadSession','saveSession','updateSessionMeta','readConfig','RuyiHyperLink','HyperLinkReceipts',
  'resolveExternalMcpServers','mcpEntryFingerprint','mcpClientFingerprints','mcpClients','flushWorkbenchLogs']);
const server=http.createServer((req,res)=>app.handleApi(req,res,req.url).catch(()=>{res.writeHead(500);res.end();}));
const ledger=dir=>path.join(home,'hyperlink',hash(fs.realpathSync(dir)));
const snapshot=dir=>fs.readdirSync(dir,{recursive:true,withFileTypes:true}).map(e=>path.join(e.parentPath,e.name)+':'+(e.isFile()?hash(fs.readFileSync(path.join(e.parentPath,e.name))):'folder')).sort().join('\n');
// One finished motion of the engine: a master file, a film and the status answer that names them.
function motion(id,text) {
  const film='motions/'+id+'/review.mp4', master='jobs/'+id+'/01/motion.npz', npz=Buffer.from(text);
  for (const [file,bytes] of [[master,npz],[film,video]]) { const at=path.join(engine,'studio',file); fs.mkdirSync(path.dirname(at),{recursive:true}); fs.writeFileSync(at,bytes); }
  return {id,npz,status:{ok:true,id,state:'done',files:[master,film],rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',operation:'kimodo_generate',checks:[{name:'artifact_integrity',status:'passed'}],artifacts:[
    {path:master,role:'master',type:'motion.clip',frames:60,fps:30,joints:77,candidate:1,bytes:npz.length,sha256:hash(npz)},
    {path:film,role:'preview',type:'video',frames:30,fps:30,sourceStart:0,sourceEnd:30,sourceFps:30,frameAligned:true,sourceSha256:hash(npz),candidate:1,sha256:hash(video),bytes:video.length}]}}};
}
(async()=>{
  try {
    let calls=0, answerOf=()=>null;
    const serverId='toolbox-kimodo', config=await app.readConfig(), entry=app.resolveExternalMcpServers(config).find(s=>s.id===serverId);
    const client={id:serverId,toolboxKimodo:true,tools:[{name:'kimodo_status'}],callTool:async(name,args)=>{ calls++; return answerOf(args?.id); }};
    app.mcpClients.set(serverId,client);
    app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
    app.RUNTIME.token=crypto.randomBytes(18).toString('hex');
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const post=(sessionId,body,route='project')=>fetch('http://127.0.0.1:'+server.address().port+'/api/hyperlink/'+route,
      {method:'POST',headers:{'content-type':'application/json','x-wcw-token':app.RUNTIME.token},body:JSON.stringify({sessionId,...body})});
    const ask=async(sessionId,body)=>{ const res=await post(sessionId,body); return {status:res.status,...await res.json()}; };
    // Makes a work in the folder the thread has now, and lets a turn name it, as 02 buildTurnSummary does.
    const make=async(session,job,state='done')=>{
      const known={[job.id]:state==='done'?job.status:{ok:true,id:job.id,state,progress:0.5}};
      answerOf=id=>known[id];
      const told=await app.RuyiHyperLink.call(client,{serverId,toolName:'kimodo_status'},{id:job.id},{session,config,workingDir:session.cwd,canPoll:()=>true});
      const run=told.rlink?.run || fs.readdirSync(ledger(session.cwd)).map(name=>name.slice(0,32)).find(name=>JSON.parse(fs.readFileSync(path.join(ledger(session.cwd),name+'.json'))).jobId===job.id);
      session=await app.loadSession(session.id);
      session.turnSeq++;
      session.messages.push({role:'user',content:'做一个动作',turnSeq:session.turnSeq},{role:'assistant',content:'好了。',turnSeq:session.turnSeq,turnSummary:{turnSeq:session.turnSeq,filesChanged:[],artifacts:[],works:[{run,component:'motion',state,title:'kimodo_generate'}]}});
      await app.saveSession(session);
      return {session,run};
    };
    const change=async(id,patch)=>{ const session=await app.loadSession(id); Object.assign(session,patch); await app.saveSession(session); return session; };

    /* ── A: only these MCP servers ── */
    const first=motion('b2'.repeat(16),'first');
    let {session:mine,run}=await make(await app.createSession({title:'mine',cwd}),first);
    const open=await ask(mine.id,{action:'library'});
    ok(open.total===1 && open.editAllowed===true && !open.looking,'A0 control: the thread may use the component, and nothing says "only looking"');
    const item=open.items[0], preview={ref:item.previews[0].ref,sha256:item.previews[0].sha256}, master={ref:item.ref,sha256:hash(first.npz)};
    // A job that still runs and whose files are silent: the page asks the component for it. That is what must stop.
    const slow=motion('c3'.repeat(16),'slow');
    ({session:mine}=await make(mine,slow,'running'));
    calls=0;
    await change(mine.id,{mcpServers:['another-server']});
    const before=snapshot(ledger(cwd));
    const seen=await ask(mine.id,{action:'library'});
    const beside=await ask(mine.id,{action:'library',series:true,threadOnly:true});
    ok(beside.series?.some(v=>v.ref===item.ref && v.limited) && !beside.canStartMotion &&
      beside.making?.some(v=>v.jobId===slow.id && !v.canStop && !v.able),'The thread shelf shows restricted works without offering edits or cancellation');
    ok(seen.total===1 && seen.items[0].ref===item.ref && seen.looking===true && seen.editAllowed===false,`A1 the work is listed, for looking (got ${JSON.stringify([seen.total,seen.looking,seen.editAllowed])})`);
    ok(seen.unfinished?.unasked===1 && !seen.unfinished.waiting && !seen.unfinished.running,`A2 a job nobody may ask about is counted as that (got ${JSON.stringify(seen.unfinished)})`);
    ok((await post(mine.id,preview,'preview')).ok && Buffer.from(await (await post(mine.id,master,'master')).arrayBuffer()).equals(first.npz),'A3 film and master are served, with their digest');
    ok(!(await post(mine.id,{...master,sha256:hash('other')},'master')).ok,'A3b a wrong digest is refused as ever');
    const record=await ask(mine.id,{action:'inspect',run});
    ok(record.ok && record.receipt?.run===run && record.recheck===undefined && record.nextActions===undefined,'A4 the record opens and offers no call');
    const modules=(await ask(mine.id,{action:'modules'})).modules.find(m=>m.id==='motion');
    ok(modules.available===true && modules.limited===true && modules.tools.every(tool=>!tool.offered),'A5 the table says: there, limited, no tool offered');
    for (const body of [{action:'brief'},{action:'plans'},{action:'studio'},{action:'release',run},{action:'rebind',run},{action:'suggest',run}]) {
      const now=await ask(mine.id,body), empty=!now.ok || !JSON.stringify(now).includes(first.id) && !JSON.stringify(now).includes(run);
      ok(empty,`A6 ${body.action} answers as the thread itself: without the component (got ${now.status} ${now.error?.code || ''})`);
    }
    const chosen=await ask(mine.id,{action:'select',ref:item.ref,run,digest:item.digest,expectedRevision:0,track:'walk',layers:[{ref:item.ref,atMs:0}]});
    ok(chosen.status===403 && chosen.error?.code==='rlink.limited','A7 nothing can be chosen, and the answer says why');
    const unknown=await ask(mine.id,{action:'select',ref:'rlink:'+'9'.repeat(32)+':0',run:'9'.repeat(32),digest:item.digest,expectedRevision:0,track:'walk'});
    ok(unknown.status===400 && unknown.error?.code==='rlink.not_found','A7b a record that is not there stays "not found"');
    ok(calls===0 && snapshot(ledger(cwd))===before,`A8 the component was never called and the ledger is unchanged, byte for byte (calls ${calls})`);
    for (const extra of [{viewer:true},{recheckProject:true},{mcpServers:[serverId]},{ctx:{viewer:true}}]) {
      const tried=await ask(mine.id,{action:'select',ref:item.ref,run,digest:item.digest,expectedRevision:0,track:'walk',...extra});
      ok(tried.status===403,`A9 a request cannot say so itself: ${Object.keys(extra)[0]}`);
    }
    const asModel=session=>app.RuyiHyperLink.inspect({action:'library',viewer:true,home:'0'.repeat(16)},{session,config,workingDir:session.cwd},config);
    ok((await asModel(await app.loadSession(mine.id))).total===0,'A10 a model in this thread sees no more than before');
    calls=0;
    await change(mine.id,{mcpServers:undefined});
    answerOf=id=>id===slow.id?slow.status:null;
    await ask(mine.id,{action:'library'});
    ok(calls===1,`A11 control: without the restriction the page asks for that job once (got ${calls})`);
    // The restriction arrives while the component is being asked: the answer of the old rule is not handed out.
    const late=motion('e5'.repeat(16),'late');
    ({session:mine}=await make(mine,late,'running'));
    client.callTool=async(name,args)=>{ await change(mine.id,{mcpServers:[]}); return late.status; };
    const raced=await ask(mine.id,{action:'library'});
    ok(raced.status===403 && raced.error?.code==='rlink.changed',`A13 a restriction set during the request ends it (got ${raced.status} ${raced.error?.code})`);
    client.callTool=async(name,args)=>{ calls++; return answerOf(args?.id); };
    for (const [name,extra] of [['component switched off',{toolbox:{autoDiscover:true,disabled:['kimodo']}}],['HyperLink off with the toolbox',{toolbox:{autoDiscover:false}}],['privacy mode',{privacyModeV1:'strict'}]]) {
      write(extra);
      const now=await ask(mine.id,{action:'library'});
      ok((!now.ok || now.total===0) && !(await post(mine.id,preview,'preview')).ok && !(await post(mine.id,master,'master')).ok,`A12 ${name}: hidden as before, restriction or not (got ${now.status} ${now.error?.code || now.total})`);
    }
    write();
    await change(mine.id,{mcpServers:undefined});

    /* ── B: the folder was changed ── */
    const other=(await make(await app.createSession({title:'other',cwd}),motion('d4'.repeat(16),'theirs'))).run;
    ok((await ask(mine.id,{action:'library'})).total===4,'B0 in the folder itself everybody sees everything, as before');
    await app.updateSessionMeta(mine.id,{cwd:moved});
    await ask(mine.id,{action:'library'});   // the new folder gets its ledger on the first look, as ever
    // A job that still runs is asked about there as well and its record completed, so only the names are compared.
    const names=()=>fs.readdirSync(path.join(home,'hyperlink'),{recursive:true}).sort().join('\n'), here=names();
    const head=await app.loadSession(mine.id);
    ok(head.cwd===moved && head.formerCwds?.length===1 && head.formerCwds[0]===cwd,'B1 the thread remembers where it worked');
    const table=await ask(mine.id,{action:'modules'});
    ok(table.homes?.length===1 && table.homes[0].works===3 && table.homes[0].path===cwd,`B2 the window learns that three works of this thread stayed there (got ${JSON.stringify(table.homes)})`);
    ok((await ask(mine.id,{action:'library'})).total===0,'B3 the shelf of the new folder is its own: nothing is mixed in');
    const back=await ask(mine.id,{action:'library',home:table.homes[0].id});
    ok(back.total===3 && back.home?.path===cwd && back.looking===true && back.editAllowed===false && !JSON.stringify(back).includes(other),`B4 the old folder shows the works of this thread and not the one of the other (got ${back.total})`);
    ok((await ask(mine.id,{action:'inspect',run:other,home:table.homes[0].id})).status===404,'B4b the other one cannot be opened by its number either');
    const byRun=await ask(mine.id,{action:'library',run});
    ok(byRun.total===1 && byRun.home?.id===table.homes[0].id,'B5 a row in the conversation finds its work without knowing the folder');
    ok((await post(mine.id,preview,'preview')).ok && (await post(mine.id,master,'master')).ok,'B6 its film and master are served');
    for (const body of [{action:'select',ref:item.ref,run,digest:item.digest,expectedRevision:0,track:'walk',home:table.homes[0].id},{action:'timeline',home:table.homes[0].id},{action:'studio',home:table.homes[0].id},{action:'modules',home:table.homes[0].id},{action:'library',home:'0'.repeat(16)},{action:'library',home:cwd},{action:'library',home:['x']}])
      ok([403,404].includes((await ask(mine.id,body)).status),`B7 refused: ${body.action} with home ${String(body.home).slice(0,20)}`);
    const untouched=names()===here;
    const elsewhere=await app.createSession({title:'stranger',cwd:engine});
    ok((await ask(elsewhere.id,{action:'library',home:table.homes[0].id})).status===404 && !(await post(elsewhere.id,preview,'preview')).ok && (await ask(elsewhere.id,{action:'library',run})).total===0,'B8 a thread that never worked there gets nothing');
    ok((await asModel(await app.loadSession(mine.id))).total===0,'B9 a model in the moved thread sees only the new folder');
    ok(untouched && (await app.loadSession(mine.id)).cwd===moved,'B10 looking back created no folder and moved nothing');
    // A record of the same run in the new folder wins, also when it is broken: no older copy is shown in its place.
    const local=ledger(moved);
    fs.mkdirSync(local,{recursive:true});
    fs.writeFileSync(path.join(local,run+'.json'),'{broken');
    ok(!(await post(mine.id,master,'master')).ok && !(await ask(mine.id,{action:'inspect',run})).ok,'B11 a damaged record here is not answered with the old copy');
    for (const name of fs.readdirSync(local)) if (name.startsWith(run)) fs.rmSync(path.join(local,name));
    // What a file from outside says about folders counts for nothing.
    const foreign=await app.createSession({title:'imported',cwd:moved,messages:[{role:'assistant',content:'x',turnSeq:1,turnSummary:{turnSeq:1,cwd,works:[{run,component:'motion',state:'done',title:'kimodo_generate'}]}}]});
    ok((await ask(foreign.id,{action:'modules'})).homes?.length===0 && (await ask(foreign.id,{action:'library',run})).total===0,'B12 an imported message opens no folder');
    // A thread that moved before the head remembered it: the summary of its own turn may still know.
    const early=await app.createSession({title:'early',cwd:moved}), stored=await app.loadSession(early.id);
    stored.turnSeq=1;
    stored.messages.push({role:'assistant',content:'x',turnSeq:1,turnSummary:{turnSeq:1,cwd,works:[{run,component:'motion',state:'done',title:'kimodo_generate'}]}});
    await app.saveSession(stored);
    ok((await ask(early.id,{action:'modules'})).homes?.[0]?.works===1,'B13 without that memory the summary of a turn helps');
    await app.updateSessionMeta(mine.id,{cwd});
    const returned=await app.loadSession(mine.id);
    ok(returned.formerCwds.length===1 && returned.formerCwds[0]===moved && (await ask(mine.id,{action:'modules'})).homes.length===0 && (await ask(mine.id,{action:'library'})).total===4,'B14 back in the old folder everything is as it was');
    await app.updateSessionMeta(mine.id,{cwd:moved});
    fs.renameSync(cwd,cwd+'-gone');
    ok((await ask(mine.id,{action:'modules'})).homes.length===0 && (await ask(mine.id,{action:'library'})).ok,'B15 an old folder that is gone is left out, and the window works');
    fs.renameSync(cwd+'-gone',cwd);
  } catch (e) {suite.fail(e.stack||e.message);}
  finally {
    server.closeAllConnections(); server.close();
    app.mcpClients.clear();app.mcpClientFingerprints.clear();
    await app.flushWorkbenchLogs();
    if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-page-')) fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
    suite.done();
  }
})();
