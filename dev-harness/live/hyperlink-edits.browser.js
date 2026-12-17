'use strict';
// Opt-in only. Supply an isolated test registry with one verified original,
// its stop audition, an accepted timing edit and a reverted trial. This
// reads existing statuses into a disposable project, never submits an edit.
require('../lib/self-isolate-home.js');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {startBrowserFixture}=require('../lib/browser-fixture');
const {createRunner}=require('../lib/harness');
const {controls}=require('./hyperlink-browser-utils');
const [registry,...jobs]=process.argv.slice(2);
const suite=createRunner('HYPERLINK LOCAL EDITS BROWSER'),{ok}=suite;

(async()=>{
  let fx;
  try {
    if (!path.isAbsolute(registry||'') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        jobs.length!==4 || new Set(jobs).size!==jobs.length || jobs.some(id=>!/^[a-f0-9]{32}$/.test(id))) {
      throw Error('Usage: node dev-harness/live/hyperlink-edits.browser.js <absolute-test-registry> <source-id> <audition-id> <applied-id> <reverted-id>');
    }
    fx=await startBrowserFixture({ok,prefix:'ruyi-hl-edits-',
      config:{stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f){
        const result=execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,...jobs],
          {encoding:'utf8',windowsHide:true,timeout:120000});
        if (JSON.parse(result.trim().split('\n').at(-1)).masters!==3) throw Error('Expected three registered masters');
      },
      async prepare(f) {
        const req=await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=req.json.session.id;
      }
    });
    const {click,expect,screenshot}=controls(fx,ok);
    const query=async action=>(await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action})).json;
    const show=i=>click('.hl-entry:nth-child('+(i+1)+')');
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated thread is active');
    if (!await fx.evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await click('#hyperlinkProjectBtn');
    await expect("document.querySelectorAll('.hl-entry').length===3",'the source, edit and reverted copy all remain inspectable');
    const library=await query('library');
    const source=library.items.find(i=>i.jobId===jobs[0]);
    if (!source) throw Error('Source not in test inventory');
    for (const [j,status] of ['applied','reverted'].entries()) {
      const index=library.items.findIndex(i=>i.jobId===jobs[2+j]);
      const edit=library.items[index],v=edit?.timeMap;
      if (v?.status!==status || edit.sourceSha256!==source.sha256) throw Error('Missing source-bound '+status+' trial');
      await show(index);
      await expect("!!document.querySelector('[data-group=mapTrial]') && !!document.querySelector('[data-download=master]')",
        status+' timing evidence is available with the registered master');
      const enabled="[data-group=selectVersion],[data-go=timing],[data-go=brief],[data-draft=delivery]";
      const reverted=status==='reverted';
      ok(await fx.evaluate('document.querySelectorAll('+JSON.stringify(enabled)+').length')===(reverted?0:4),
        status+' copy exposes only the relevant next actions');
      if (!reverted) await click('[data-group=mapTrial] summary');
      const metrics=await fx.evaluate("document.querySelectorAll('[data-group=mapTrial][open] dd').length");
      ok(metrics===8 && await fx.evaluate("document.querySelectorAll('[data-group=mapTrial] dd .hl-badge').length")===
        v.regressions.filter(k=>!k.startsWith('lostSupport')).length,'all trial metrics and true regressions are distinguished');
      await fx.evaluate("document.querySelector('[data-group=mapTrial]').scrollIntoView({block:'center'})");
      await screenshot('timing-'+status);
      await click('[data-group=mapTrial] button');
      const values=JSON.stringify([v.startFrame,v.endFrame-1].join(','));
      await expect("[...document.querySelectorAll('[data-group=interval][open] input[type=number]')].slice(0,2).map(n=>n.value).join() === "+values,
        'inspecting the trial opens its precise absolute window');
      await fx.resize(320,568);
      ok(await fx.evaluate("[...document.querySelectorAll('[data-group=mapTrial], [data-group=mapTrial] dd')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
        status+' measurements fit at 320px');
      await fx.resize(1280,900);
    }
    const history=await query('list');
    const index=history.items.findIndex(i=>i.operation==='motion_audition');
    if (index<0) throw Error('Missing audition');
    await click('[data-section=history]');
    await expect("document.querySelectorAll('.hl-entry').length===4",'four jobs are registered');
    await show(index);
    await expect("!!document.querySelector('[data-advice=proposed] [data-time=open]') && !document.querySelector('[data-time=load],[data-draft=brief]')",
      'historical advice links to the source without authorizing an edit or overwriting a different form');
    await click('[data-advice] [data-group=mapPoints] summary');
    await fx.resize(360,740);
    ok(await fx.evaluate("document.querySelectorAll('[data-advice] .hl-phase-list li').length>0 && [...document.querySelectorAll('[data-advice], [data-advice] .hl-route-plot, [data-advice] li')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'fractional source keys and proposed shift fit the mobile screen');
    await click('[data-time=open]');
    await expect("!!document.querySelector('[data-group=interval][open]') && document.querySelectorAll('.hl-entry').length===1",
      'stop advice opens a source-bound range in the original');
    ok((await query('list')).total===4 && (await query('tracks')).total===0,'inspecting advice and trial values created no jobs or tracks');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch(e) {
    suite.fail(e.message);
  } finally {
    if (fx) await fx.close();
  }
  suite.done({exit:true});
})();
