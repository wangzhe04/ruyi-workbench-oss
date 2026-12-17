'use strict';
// Windows opt-in acceptance for a trusted local Full extraction and optional
// lab registry. All stores and sessions belong to this throwaway project.
// node dev-harness/live/hyperlink-package.js <Workbench> [<registry> <job id>...]
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {releaseEnvironment}=require('../lib/release-checks');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const [source,registry,...ids]=process.argv.slice(2);
const base=fs.realpathSync.native(path.resolve(source));
const node=path.join(base,'runtime','node','node.exe');
const exe=path.join(base,'Ruyi.exe');
const entry=path.join(base,'app','server.js');

async function launch(program,args) {
  const temp=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(temp,'ruyi-hyperlink-release-'));
  const home=path.join(root,'home'),work=path.join(root,'work');
  let child;
  try {
    for (const dir of [home,work]) fs.mkdirSync(dir);
    const env=releaseEnvironment(path.join(root,'user'),home);
    for (const key of Object.keys(env)) if (/PASSWORD|TOKEN|SECRET|KEY|AUTH|CREDENTIAL/i.test(key)) delete env[key];
    Object.assign(env,{RUYI_HYPERLINK:'1',RUYI_TOOLBOX_HOME:registry||path.join(root,'empty'),
      RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry||path.join(root,'empty'),'components')});
    fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({configSchema:12,privacyModeV1:'off',
      desktopMcp:{enabled:false,autodetect:false},toolbox:{autoDiscover:true},stewardEnabledV1:false,
      externalMcpServers:[],autoImportMcpServers:false,autoImportClaudeCodeMcp:false,includeWorkbenchMcp:false,
      schedulerEnabledV1:false,defaultWorkspace:work,permissionMode:'acceptEdits',uiMode:'pro'}));
    if (registry) {
      assert(path.isAbsolute(registry) && ids.length && ids.every(id=>/^[a-f0-9]{32}$/.test(id)));
      cp.execFileSync(node,[path.join(__dirname,'hyperlink-seed.js'),home,work,registry,...ids,'--subtitle-fixture'],
        {cwd:base,windowsHide:true,timeout:180000,stdio:'pipe',env:{...env,RUYI_TEST_SERVER_JS:entry}});
    }
    const probe=net.createServer();
    probe.listen(0,'127.0.0.1');
    await once(probe,'listening');
    const port=probe.address().port;
    await new Promise(resolve=>probe.close(resolve));
    child=cp.spawn(program,[...args,'serve','--port',String(port)],{windowsHide:true,cwd:base,env,stdio:'ignore'});
    await once(child,'spawn');
    const endpoint='http://127.0.0.1:'+port;
    let token;
    for (let i=0;i<240&&!token;i++) {
      assert.equal(child.exitCode,null,'packaged server exited');
      try {
        const runtime=JSON.parse(fs.readFileSync(path.join(home,'runtime.json'),'utf8'));
        if (runtime.port===port && (await fetch(endpoint+'/health',{signal:AbortSignal.timeout(2500)})).ok)
          token=runtime.token;
      } catch {}
      if (!token) await delay(250);
    }
    assert(token,'no isolated runtime');
    const post=(route,body,key=token)=>fetch(endpoint+'/api/'+route,{method:'POST',signal:AbortSignal.timeout(30000),
      headers:{'content-type':'application/json','x-wcw-token':key},body:JSON.stringify(body)});
    const page=await fetch(endpoint+'/');
    assert(page.ok && (await page.text()).includes('/css/views/hyperlink.css'));
    const shell=await fetch(endpoint+'/app.js');
    assert(shell.ok && (await shell.text()).includes('./js/hyperlink-project.js'));
    const panel=await fetch(endpoint+'/js/hyperlink-project.js');
    assert(panel.ok && digest(Buffer.from(await panel.arrayBuffer()))===
      digest(fs.readFileSync(path.join(base,'app/public/js/hyperlink-project.js'))));
    const session=(await (await post('sessions',{title:'HyperLink Test',cwd:work,mcpServers:['toolbox-kimodo']})).json()).session;
    assert(session?.id);
    const sessionId=session.id;
    const query=async args=>{
      const response=await post('hyperlink/project',{sessionId,...args});
      assert.equal(response.status,200,args.action);
      const reply=await response.json();
      assert.equal(reply.ok,true,args.action);
      return reply;
    };
    assert.equal((await post('hyperlink/project',{sessionId,action:'list'},'invalid')).status,403);
    const capabilities=await query({action:'capabilities'});
    assert.equal(capabilities.version,'2.0.0');
    const library=await query({action:'library',limit:40});
    if (registry) {
      assert(library.total>0);
      const clip=library.items.find(a=>a.previews.length>0);
      assert(clip,'no linked preview');
      for (const [type,file] of [['master',clip],['preview',clip.previews[0]]]) {
        const response=await post('hyperlink/'+type,{sessionId,ref:file.ref,sha256:file.sha256});
        assert.equal(response.status,200);
        const bytes=Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.length,file.bytes);
        assert.equal(digest(bytes),file.sha256);
      }
      const track='trial';
      const payload={action:'select',track,expectedRevision:0,run:clip.run,digest:clip.digest,ref:clip.ref,layers:[{atMs:0,ref:clip.ref}]};
      assert.equal((await query(payload)).revision,1);
      assert.equal((await query({action:'timeline',track})).tracks[0].sha256,clip.sha256);
      assert.equal((await post('hyperlink/project',{sessionId,...payload})).status,409);
    } else assert.equal(library.total,0);
    console.log('PASS',path.basename(program),'HyperLink',capabilities.version,library.total,'masters',library.items.reduce((n,a)=>n+a.previews.length,0),'previews');
  } finally {
    if (child?.pid && child.exitCode===null) {
      const closed=once(child,'close');
      child.kill();
      await closed;
    }
    if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-hyperlink-release-') && fs.realpathSync.native(root)===root)
      await fs.promises.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  }
}

async function main() {
  const facts=JSON.parse(fs.readFileSync(path.join(base,'HyperLink-build.json'),'utf8'));
  assert.equal(facts.serverSha256,digest(fs.readFileSync(entry)));
  assert.equal(facts.standaloneSha256,digest(fs.readFileSync(exe)));
  cp.execFileSync(node,['app/build.js','--check'],{cwd:base,windowsHide:true,timeout:60000});
  await launch(node,[entry]);
  await launch(exe,[]);
}
main().catch(error=>{console.error(error.stack?.split('\n').slice(0,6).join('\n'));process.exitCode=1;});
