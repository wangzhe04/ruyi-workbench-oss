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
const pairedEdit=jobs.length===5;
const suite=createRunner('HYPERLINK LOCAL EDITS BROWSER'),{ok}=suite;

(async()=>{
  let fx;
  try {
    if (!path.isAbsolute(registry||'') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        ![4,5].includes(jobs.length) || new Set(jobs).size!==jobs.length || jobs.some(id=>!/^[a-f0-9]{32}$/.test(id))) {
      throw Error('Usage: node dev-harness/live/hyperlink-edits.browser.js <absolute-test-registry> <source-id> <audition-id> <applied-id> <reverted-id> [patch-id]');
    }
    fx=await startBrowserFixture({ok,prefix:'ruyi-hl-edits-',
      config:{newLook:false,stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f){
        const result=execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,...jobs],
          {encoding:'utf8',windowsHide:true,timeout:120000});
        if (JSON.parse(result.trim().split('\n').at(-1)).masters!==jobs.length-1) throw Error('Unexpected master count');
      },
      async prepare(f) {
        const req=await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=req.json.session.id;
      }
    });
    const {click,type,expect,screenshot}=controls(fx,ok);
    const query=async action=>(await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action})).json;
    const show=i=>click('.hl-entry:nth-child('+(i+1)+')');
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated thread is active');
    if (!await fx.evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await click('#hyperlinkProjectBtn');
    await expect("document.querySelectorAll('.hl-entry').length==="+(jobs.length-1),'the source, edit and reverted copy all remain inspectable');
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
    if (pairedEdit) {
      const index=library.items.findIndex(i=>i.jobId===jobs[4]);
      const edit=library.items[index]?.patch;
      if (!edit || edit.sourceSha256!==source.sha256 || source.frames>300) throw Error('Need a matching short body edit');
      await show(index);
      await click('[data-group=patchResult] summary');
      const stats=await fx.evaluate("document.querySelector('[data-group=patchResult]').innerText");
      ok([edit.generatedFrames,edit.preservedFrames,edit.blendFrames,edit.strength,edit.sourceSha256.slice(0,8)]
        .every(n=>stats.includes(String(n))),'the actual body edit shows the generated scope and source hash');
      await click('[data-group=patchResult] button');
      await expect("document.querySelector('[data-group=interval][open] input')?.value==='"+edit.startFrame+"'",
        'the delivered body edit opens the exact replacement range');
      await show(library.items.indexOf(source));
      await click('[data-group=interval] summary');
      await type('[data-group=interval] label:nth-of-type(1) input',edit.startFrame);
      await type('[data-group=interval] label:nth-of-type(2) input',edit.endFrame-1);
      await click('[data-go=timing]');
      await type('[data-time=mode]','patch');
      await type('[data-time=part]',edit.bodyPart);
      await type('[data-time=patchStrength]',edit.strength);
      await type('[data-time=patchBlend]',edit.blendFrames);
      await click('[data-time=example]');
      const description=await fx.evaluate("document.querySelector('[data-time=prompt]').value");
      ok(!!description && await fx.evaluate("document.querySelector('[data-time=example]').disabled && !document.querySelector('[data-draft=brief]')"),
        'an explicit example fills the local field only and cannot overwrite an existing description');
      await click('.hl-brief .primary');
      await expect("!!document.querySelector('[data-group=patchPlan]') && !!document.querySelector('[data-group=patchInclude]') && !!document.querySelector('[data-draft=brief]')",
        'a partial redo reports an unspent quote and separate text disclosure');
      const id=await fx.evaluate("document.querySelector('[data-group=briefId] input').value");
      const quote=(await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action:'brief',brief:{id}})).json;
      ok(quote.ok && quote.executed===false && quote.stage==='generate' && quote.estimate.frames===source.frames &&
        quote.estimate.generatedFrames===edit.generatedFrames && quote.estimate.frameSteps===edit.generatedFrames*24 &&
        quote.budget.limits.frameSteps===quote.estimate.frameSteps && quote.budget.limits.candidates===1 &&
        quote.budget.limits.generations===1 && !quote.budget.limits.repairs && quote.budget.limits.auditions===1 &&
        Object.values(quote.budget.used).every(n=>n===0) && quote.next?.promptRequired===true && !JSON.stringify(quote).includes(description),
        'only the selected frames count toward model work and ID lookup cannot recover the description');
      await fx.resize(360,740);
      await fx.evaluate("document.querySelector('[data-group=localTiming]').scrollIntoView({block:'center'})");
      await screenshot('patch-mobile');
      ok(await fx.evaluate("[...document.querySelectorAll('[data-group=localTiming] .hl-field, [data-group=patchPlan], .hl-brief-result')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
        'the body-edit controls and quote fit at 360px');
      await fx.resize(1280,900);
      await click('[data-mode=lookup]');
      await click('.hl-brief .primary');
      await expect("!!document.querySelector('[data-draft=brief]') && !document.querySelector('[data-time=attach]') && !document.querySelector('.hl-brief').textContent.includes("+JSON.stringify(description)+")",
        'reopening a patch by ID exposes only the ordinary ID draft');
      await click('[data-group=costTitle] summary');
      await click('[data-cost=read]');
      await expect("document.querySelector('[data-cost=result]')?.innerText.includes('1 个预检 · 0 个引擎任务') && !document.querySelector('[data-cost=result] dd')",
        'an unsubmitted preflight has no charged job or inferred provider time');
      await click('[data-mode=single]');
      ok(await fx.evaluate("document.querySelector('[data-time=prompt]').value==='' && !document.querySelector('[data-time=attach]')"),
        'leaving the form clears the description without restoring a stale authorization');
      await click('[data-mode=sequence]');
      await type('.hl-sequence [name=preset]','free');
      for (const i of [1,2]) await type('.hl-sequence [data-phase="'+i+'"] [name=seconds]',source.frames/60);
      await click('[data-group=seqOptions] summary');
      await type('[name=whole]',source.ref);
      await type('.hl-sequence [name=skeleton]',source.skeleton);
      await click('[data-group=localTiming] summary');
      await type('[data-time=mode]','patch');
      await type('[data-time=part]',edit.bodyPart);
      await type('[data-time=first]',edit.startFrame);
      await type('[data-time=last]',edit.endFrame-1);
      await type('[data-time=patchBlend]',edit.blendFrames);
      await type('[data-time=prompt]',description);
      await click('.hl-sequence .primary');
      await expect("!!document.querySelector('[data-group=patchInclude]') && document.querySelector('.hl-estimate').innerText.includes('"+(24*edit.generatedFrames)+"')",
        'a sequence edit also charges only the selected window');
      await click('[data-group=costTitle] summary');
      await type('[data-cost=ids]',id+'\n'+id);
      await click('[data-cost=read]');
      await expect("document.querySelector('[data-cost=result]')?.innerText.includes('2 个预检 · 0 个引擎任务') && !document.querySelector('[data-cost=result] dd') && !document.querySelector('.hl-brief-result').innerText.includes("+JSON.stringify(description)+")",
        'combining actual sequence and single-clip drafts by ID counts each once and keeps the text private');
      await click('[data-group=costTitle] summary');
      await click('[data-group=patchInclude] summary');
      ok(await fx.evaluate("document.querySelector('[data-time=review]').innerText==="+JSON.stringify(description)+" && document.querySelector('#promptInput').value===''"),
        'before attachment the exact text is shown and the composer remains untouched');
      await type('[data-time=patchStrength]',.7);
      ok(await fx.evaluate("!document.querySelector('[data-time=attach],[data-draft=brief]')"),
        'editing strength invalidates both draft controls');
      await click('.hl-sequence .primary');
      await click('[data-group=patchInclude] summary');
      await fx.evaluate("document.querySelector('#promptInput').value='Keep this note'");
      await click('[data-time=attach]');
      const draft=await fx.evaluate("document.querySelector('#promptInput').value");
      ok(draft.startsWith('Keep this note\n') && draft.includes(JSON.stringify(description)) && /brief\.id=[0-9a-f]{64}/.test(draft) &&
        !draft.includes('jobs/') && !draft.includes(source.ref),'only explicit attachment appends the quoted description and authorized preflight ID');
      await click('#hyperlinkProjectBtn');
      await expect("document.querySelectorAll('.hl-entry').length===4",'the four registered masters are unchanged after drafting');
    }
    const history=await query('list');
    const index=history.items.findIndex(i=>i.operation==='motion_audition');
    if (index<0) throw Error('Missing audition');
    await click('[data-section=history]');
    await expect("document.querySelectorAll('.hl-entry').length==="+jobs.length,'all supplied jobs are registered');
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
    ok((await query('list')).total===jobs.length && (await query('tracks')).total===0,'inspecting advice and trial values created no jobs or tracks');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch(e) {
    suite.fail(e.message);
  } finally {
    if (fx) await fx.close();
  }
  suite.done({exit:true});
})();
