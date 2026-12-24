'use strict';
require('./lib/self-isolate-home');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http');
const crypto=require('node:crypto');
const {loadServerInternals}=require('./lib/server-internals');
const {releaseEnvironment}=require('./lib/release-checks');
const {createRunner}=require('./lib/harness');
const {video}=require('./lib/reference-media-fixtures');
const suite=createRunner('HYPERLINK PROJECT'), {ok}=suite;
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const temp=path.resolve(os.tmpdir()), root=fs.mkdtempSync(path.join(temp,'ruyi-rlink-project-'));
const [home,cwd,registry,engine]=['home','work','components','engine'].map(f=>path.join(root,f));
for (const d of [home,cwd,registry,engine]) fs.mkdirSync(d);
Object.assign(process.env,releaseEnvironment(path.join(root,'profile'),home),{
  RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1'
});
fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',
  run:{cwd:engine,command:process.execPath,args:['--version']}}));
fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({privacyModeV1:'off',toolbox:{autoDiscover:true},
  desktopMcp:{enabled:false,autodetect:false},autoImportMcpServers:false,externalMcpServers:[],stewardEnabledV1:false,
  schedulerEnabledV1:false,defaultWorkspace:cwd,permissionMode:'acceptEdits'}));
const app=loadServerInternals(['handleApi','RUNTIME','createSession','loadSession','saveSession','readConfig','RuyiHyperLink',
  'resolveExternalMcpServers','mcpEntryFingerprint','mcpClientFingerprints','mcpClients','flushWorkbenchLogs']);
const server=http.createServer((req,res)=>app.handleApi(req,res,req.url).catch(()=>{res.writeHead(500);res.end();}));
const id='b2'.repeat(16), asset='motions/'+id+'/review.mp4', assetPath=path.join(engine,'studio',asset);
const master='jobs/'+id+'/01/motion.npz';
const masterFile=path.join(engine,'studio',master), npz=Buffer.from('parent');
fs.mkdirSync(path.dirname(masterFile),{recursive:true});
fs.writeFileSync(masterFile,npz);
fs.mkdirSync(path.dirname(assetPath),{recursive:true});
fs.writeFileSync(assetPath,video);
const status={ok:true,id,state:'done',files:[master,asset],rlink:{schema:'ruyi.hyperlink.v1',profile:'motion',
  operation:'kimodo_generate',checks:[{name:'artifact_integrity',status:'passed'}],artifacts:[
    {path:master,role:'master',type:'motion.clip',frames:60,fps:30,joints:77,candidate:1,bytes:npz.length,sha256:hash(npz)},
    {path:asset,role:'preview',type:'video',frames:30,fps:30,sourceStart:0,sourceEnd:30,sourceFps:30,frameAligned:true,
      sourceSha256:hash('parent'),candidate:1,sha256:hash(video),bytes:video.length}
  ]}};
(async()=>{
  try {
    const session=await app.createSession({title:'local project',cwd}), config=await app.readConfig();
    const sessionId=session.id, serverId='toolbox-kimodo';
    const entry=app.resolveExternalMcpServers(config).find(s=>s.id===serverId);
    const client={id:serverId,toolboxKimodo:true,tools:[{name:'kimodo_status'}],callTool:async()=>status};
    app.mcpClients.set(serverId,client);
    app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
    const answer=await app.RuyiHyperLink.call(client,{serverId,toolName:'kimodo_status'},{id},{session,config,workingDir:cwd,canPoll:()=>true});
    ok(answer.ok && !!answer.rlink.run,'authenticated local status stored');
    app.RUNTIME.token=crypto.randomBytes(18).toString('hex');
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const post=(body,route='project',token=app.RUNTIME.token)=>fetch('http://127.0.0.1:'+server.address().port+'/api/hyperlink/'+route,
      {method:'POST',headers:{'content-type':'application/json','x-wcw-token':token},body:JSON.stringify({sessionId,...body})});
    ok((await post({action:'library'},'project','wrong')).status===403,'no project metadata without a token');
    ok((await post({},'preview','wrong')).status===403,'no preview without a token');
    ok((await post({},'master','wrong')).status===403,'no master without a token');
    ok((await post({action:'library',sessionId:'../escape'})).status===400,'session traversal denied');
    ok((await post({action:'motion_editor_import'})).status===400,'project API has no engine execution path');
    const list=await (await post({action:'library'})).json();
    ok(list.ok && list.editAllowed && list.items?.length===1,'session-scoped project and edit mode');
    const {ref,run,digest,previews}=list.items[0], preview={ref:previews[0].ref,sha256:previews[0].sha256};
    const requested={ref,sha256:hash(npz)};
    const data=await post(requested,'master');
    ok(data.ok && data.headers.get('content-type')==='application/octet-stream' &&
      data.headers.get('content-disposition')==='attachment; filename="Ruyi-b2b2b2b2-1.npz"' &&
      data.headers.get('cache-control')==='no-store' && Buffer.from(await data.arrayBuffer()).equals(npz),
      'master is an independently verified attachment');
    ok(!(await post({path:masterFile,sha256:hash(npz)},'master')).ok,'download has no caller-controlled path');
    ok(!(await post({...requested,sha256:hash('other')},'master')).ok,'wrong master digest denied');
    ok(!(await post(preview,'master')).ok && !(await post(requested,'preview')).ok,'media types cannot be interchanged');
    const alias=masterFile+'.alias';
    fs.linkSync(masterFile,alias);
    ok(!(await post(requested,'master')).ok,'master hard links rejected');
    fs.unlinkSync(alias);
    fs.writeFileSync(masterFile,Buffer.from('edited'));
    ok(!(await post(requested,'master')).ok,'same-length master edit rejected');
    fs.writeFileSync(masterFile,npz);
    const selection={action:'select',ref,run,digest,expectedRevision:0,track:'walk',layers:[{ref,atMs:0}]};
    ok((await post(selection)).ok,'selection through the API');
    ok((await post(selection)).status===409,'stale selection conflict');
    ok((await post({action:'select',ref,run,digest,track:'walk',expectedRevision:1,preserveLayers:true,marker:{event:'beat',atMs:500}})).ok,
      'append timeline event without replacing the selection');
    const timeline=await (await post({action:'timeline',track:'walk'})).json();
    ok(timeline.tracks?.[0].ref===ref && timeline.events[0].event==='beat','selection and marker publish together');
    const media=await post(preview,'preview');
    ok(media.ok && media.headers.get('cache-control')==='no-store' && hash(Buffer.from(await media.arrayBuffer()))===hash(video),
      'binary preview reopens only the verified studio file');
    ok(!(await post({...preview,sha256:hash('other')},'preview')).ok,'wrong version denied');
    ok(!(await post({path:assetPath,sha256:hash(video)},'preview')).ok,'caller cannot supply its own file name');
    const alternative=await app.createSession({title:'other',cwd:engine});
    ok(!(await post({...preview,sessionId:alternative.id,cwd},'preview')).ok,'a different workspace cannot claim the preview');
    ok(!(await post({...requested,sessionId:alternative.id,cwd},'master')).ok,'a different workspace cannot claim the master');
    const modified=Buffer.from(video); modified[modified.length-1]^=1;
    fs.writeFileSync(assetPath,modified);
    ok(!(await post(preview,'preview')).ok,'same-size video change rejected');
    fs.writeFileSync(assetPath,video);
    const updated=await app.loadSession(sessionId);
    updated.permissionMode='plan';
    await app.saveSession(updated);
    ok((await post({...selection,expectedRevision:2,permissionMode:'bypass'})).status===403,'cannot elevate a plan-only session');
    // 155, 3.2: "use only these MCP servers" limits what the thread calls, and no longer hides from the person what is there.
    // Until 3.1 these three were refused or empty. hyperlink-page.e2e.js has the whole rule, also for models.
    updated.permissionMode='acceptEdits';
    updated.mcpServers=[];
    await app.saveSession(updated);
    ok((await post(preview,'preview')).ok && (await post(requested,'master')).ok,'a restricted thread still shows its own finished files');
    const shown=await (await post({action:'library'})).json();
    ok(shown.total===1 && shown.looking===true && shown.editAllowed===false,'a restricted library lists the works, for looking only');
    const refused=await post({...selection,expectedRevision:2,mcpServers:[serverId]});
    ok(refused.status===403 && (await refused.json()).error?.code==='rlink.limited','MCP restriction is read from the saved session: nothing can be chosen');
    process.env.RUYI_HYPERLINK='0';
    ok((await post({action:'list'})).status===403,'feature off disables the UI endpoints');
  } catch (e) {suite.fail(e.stack||e.message);}
  finally {
    server.closeAllConnections(); server.close();
    app.mcpClients.clear();app.mcpClientFingerprints.clear();
    await app.flushWorkbenchLogs();
    if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-project-')) fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
    suite.done();
  }
})();
