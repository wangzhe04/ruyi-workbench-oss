'use strict';
// Optional fixture for a disposable browser project + known trusted registry.
// By default only requests kimodo_status and optionally registers an SRT.
// --audition-five=<test-session> additionally checks the five synthetic
// actions on CPU. No model generation, repair, preview or editor calls.
const fs=require('node:fs'), path=require('node:path');
const {releaseEnvironment}=require('../lib/release-checks');
const {loadServerInternals}=require('../lib/server-internals');
const assert=require('node:assert/strict');
async function main() {
  const [home,cwd,registry,...ids]=process.argv.slice(2);
  const audition=ids.at(-1)?.startsWith('--audition-five=')?ids.pop().slice('--audition-five='.length):undefined;
  if (audition!==undefined) assert.match(audition,/^[a-zA-Z0-9_-]{1,128}$/);
  const subtitle=ids.at(-1)==='--subtitle-fixture';
  if (subtitle) ids.pop();
  assert([home,cwd,registry].every(p=>p && path.isAbsolute(p)));
  assert(ids.length>0 && ids.every(id=>/^[0-9a-f]{32}$/.test(id)));
  assert(fs.existsSync(path.join(home,'config.json')) && path.dirname(cwd)===path.dirname(home));
  assert(path.basename(path.dirname(home)).startsWith('ruyi-') && path.basename(home)==='home' && path.basename(cwd)==='work');
  Object.assign(process.env,releaseEnvironment(path.join(path.dirname(home),'probe'),home),{
    RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')
  });
  const app=loadServerInternals(['readConfig','invokeAdaptiveMcpTool','toolCall','killAllMcpClients','flushWorkbenchLogs']);
  const ctx={session:{id:audition||'rlink-seed',cwd,mcpServers:['toolbox-kimodo']},workingDir:cwd,config:await app.readConfig()};
  try {
    if (subtitle) {
      const file='dialogue-fixture.srt';
      fs.writeFileSync(path.join(cwd,file),
        '1\n00:00:00,600 --> 00:00:00,950\nFixture one\n\n2\n00:00:01,200 --> 00:00:01,500\nFixture two\n',{flag:'wx'});
      const registered=await app.toolCall('file_read',{path:file,hyperlinkAsset:true},ctx);
      assert(registered.rlink?.run && registered.rlink.recorded!==false,'fixture subtitle not registered');
    }
    for (const id of ids) {
      const r=await app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__kimodo_status',{id},ctx);
      assert(r.rlink?.run && r.rlink.recorded!==false && ['done','partial'].includes(r.rlink.state),'missing or unverified job');
    }
    const lib=await app.toolCall('hyperlink',{action:'library'},ctx);
    assert(lib.ok);
    const summary={jobs:ids.length,masters:lib.total,previews:lib.items.reduce((n,i)=>n+i.previews.length,0)};
    if (audition) {
      assert.equal(lib.total,5);
      const actions=['idle','walk','run','stop','turn'].map(activity=>({activity,seconds:activity==='stop'?2.5:2}));
      // Use the same plan identity as the stock-only UI preset. The budget
      // permits CPU auditions only, regardless of the default device.
      const brief={actions,budget:{generations:0,candidates:0,auditions:5,frameSteps:0},returnNext:true};
      let p=await app.toolCall('hyperlink',{action:'brief',brief},ctx);
      const id=p.briefId;
      for (let i=0;p.next && i<5;i++) {
        assert(p.ok && p.stage==='audition' && p.next.tool==='motion_audition');
        const invoke=(name,args)=>app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__'+name,args,ctx);
        p=await invoke('motion_audition',{...p.next.arguments,rlinkWait:120});
        if (p.pending) {
          assert.equal(p.next?.tool,'kimodo_status');
          p=await invoke('kimodo_status',p.next.arguments);
        }
        assert(p.ok && p.briefId===id && !p.pending);
      }
      assert.equal(p.stage,'shortlist');
      assert.equal(p.budget.used.generations,0);
      assert.equal(p.budget.used.candidates,0);
      assert.equal(p.budget.used.frameSteps,0);
      assert.equal(p.budget.used.auditions,5);
      assert(p.items.every(r=>r.status==='shortlisted' && lib.items.some(m=>m.ref===r.ref && m.sha256===r.sha256)));
      Object.assign(summary,{briefId:id,stage:p.stage});
    }
    console.log(JSON.stringify(summary));
  } finally { await app.killAllMcpClients(); await app.flushWorkbenchLogs(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
