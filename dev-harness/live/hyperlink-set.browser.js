'use strict';
// Opt-in only. An isolated test registry must have one completed synthetic
// idle/walk/run/stop/turn batch. Setup authorizes five CPU motion_audition
// checks through the controlled test helper, with generation disabled. The
// workbench itself only reads the resulting plan and navigates its evidence.
require('../lib/self-isolate-home.js');
const fs=require('node:fs');
const path=require('node:path');
const {promisify}=require('node:util');
const execFile=promisify(require('node:child_process').execFile);
const {startBrowserFixture}=require('../lib/browser-fixture');
const {createRunner}=require('../lib/harness');
const {controls}=require('./hyperlink-browser-utils');
const [registry,job,permission]=process.argv.slice(2);
const suite=createRunner('HYPERLINK SET LIVE BROWSER');
const {ok}=suite;

// Only save the project dialog without the ID entry or the surrounding app.
async function captureShortlist(fx,screenshot) {
  if (!path.isAbsolute(process.env.RUYI_HYPERLINK_UI_EVIDENCE||'')) return;
  for (const [name,width,height] of [['desktop',1240,900],['mobile',390,866]]) {
    await fx.cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:false});
    await fx.cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
    await fx.evaluate(width>710?"document.querySelector('.hl-brief').scrollTop=0":
      "document.querySelector('.hl-brief-result').scrollIntoView({block:'start'})");
    await fx.evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1)))))");
    const bounds=await fx.evaluate(String.raw`(()=>{
      const dialog=document.querySelector('.hl-dialog');
      const fields=[...dialog.querySelectorAll('input,textarea')].filter(n=>n.checkVisibility()).map(n=>n.value);
      if (/(?:Users|OneDrive|https?:|\\|[a-f0-9]{32}|[a-z]:\/)/i.test([dialog.innerText,...fields].join(' '))) return null;
      const r=dialog.getBoundingClientRect();
      return {x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.width),height:Math.ceil(r.height)};
    })()`);
    if (!bounds) throw Error('Unexpected private data in the test dialog');
    await screenshot('set-shortlist-'+name,bounds);
  }
}

(async()=>{
  let fx,briefId;
  try {
    if (!path.isAbsolute(registry||'') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        !/^[a-f0-9]{32}$/.test(job) || permission!=='--audition-five') {
      throw Error('Usage: node dev-harness/live/hyperlink-set.browser.js <isolated-test-registry> <test-generation-id> --audition-five');
    }
    fx=await startBrowserFixture({
      ok,prefix:'ruyi-hl-set-',
      config:{newLook:false,stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',
        autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      async prepare(f) {
        fx=f;
        const result=await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=result.json.session.id;
        // Create the authenticated session first, but open the browser only
        // once all CPU audits finish. No browser must sit idle for the run.
        const begun=Date.now();
        const {stdout}=await execFile(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),
          f.home,f.work,registry,job,'--audition-five='+f.sid],{encoding:'utf8',windowsHide:true,timeout:300000});
        const seed=JSON.parse(stdout.trim().split('\n').at(-1));
        if (seed.stage!=='shortlist' || !/^[a-f0-9]{64}$/.test(seed.briefId)) throw Error('No completed test action set');
        briefId=seed.briefId;
        console.log('SET CPU seed',Date.now()-begun,'ms');
      }
    });
    const {click,type,expect,screenshot}=controls(fx,ok);
    const read=async (action,fields={})=>{
      const start=Date.now();
      const response=await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action,...fields},120000);
      console.log('SET read',action,Date.now()-start,'ms',response?.status);
      if (!response?.json) throw Error('No response to '+action+' (server exit '+fx.server.exitCode+')');
      return response.json;
    };
    const initial=await read('brief',{brief:{id:briefId}});
    if (!initial.ok || initial.stage!=='shortlist') throw Error('No matching registered action set in test thread');
    ok(initial.executed===false && initial.reviewRequired===true && !initial.next && initial.items.length===5 &&
      new Set(initial.items.map(r=>r.sha256)).size===5 && initial.items.every(r=>r.source==='library' && r.status==='shortlisted'),
      'five different stock sources are bound to the approved trials, pending review');
    const baseTracks=await read('tracks');
    const baseHistory=await read('list');
    if (!baseTracks.ok || !Array.isArray(baseTracks.tracks) || !baseHistory.ok || !Number.isInteger(baseHistory.total))
      throw Error('Unable to verify the initial track or task list');
    const lookup='[data-mode=lookup]';
    const run='.hl-brief .primary';
    const ready="document.querySelectorAll('.hl-set-item [data-view=clip]').length===5 && document.querySelectorAll('.hl-set-item [data-view=trial]').length===5";
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated five-action thread is active');
    if (!await fx.evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await click('#hyperlinkProjectBtn');
    await expect("document.querySelectorAll('.hl-entry').length===5",'five real masters are available');
    await click('[data-section=brief]');
    await click(lookup);
    await type('.hl-brief [name=id]',briefId);
    await click(run);
    await expect(ready,'lookup opens all five shortlisted clips with individual trial links');
    ok(await fx.evaluate("document.querySelector('.hl-brief-result').innerText.includes('待人工审片') && !document.querySelector('[data-draft=brief], [data-copy=brief]')"),
      'completed trials are not approval or a further execution proposal');
    await click('[data-group=briefUsage] summary');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief-result dd')].map(e=>e.innerText).join()==='0 / 0,0 / 0,5 / 5,0 / 0'"),
      'the journal records five trials, zero new candidates and zero used frame-steps');
    await click('[data-group=briefUsage] summary');
    await fx.resize(360,740);
    const ledger=await read('brief',{brief:{costs:[briefId,briefId]}});
    const c=ledger.costs;
    if (!ledger.ok || !c || ledger.executed!==false) throw Error('Cannot read the costs of the stock assignment');
    ok(c.jobs===5 && c.briefs.length===1 && c.reserved.auditions===5 && !c.reserved.generations &&
      c.reserved.frameSteps===0 && c.providerTokens===null && c.auditions.distinctSources===5 &&
      c.engine.measuredJobs+c.engine.missingJobs===5,'the same five CPU auditions count once with zero reserved frame-steps');
    await click('[data-group=costTitle] summary');
    await type('[data-cost=ids]',briefId+'\n'+briefId);
    await click('[data-cost=read]');
    await expect("!!document.querySelector('[data-group=costJobs]') && document.querySelector('[data-cost=result]').innerText.includes('5 个引擎任务') && document.querySelector('[data-cost=result]').innerText.includes('Token')",
      'the real usage view de-duplicates repeated IDs and keeps provider usage separate');
    const nums=await fx.evaluate("[...document.querySelectorAll('[data-cost=result] > dl dd')].map(n=>n.textContent)");
    ok(nums[0]==='0' && nums[2]===c.auditions.passedAtLeastOnce+' / 5' && nums[3]===c.auditions.supportedAtLeastOnce+' / 5' &&
      (nums[1]==='—')===(c.engine.summedMs===null),'the displayed reserve, engine clock and distinct results match their ledger');
    await click('[data-group=costJobs] summary');
    if (c.engine.measuredJobs) await click('[data-group=costClocks] summary');
    ok(await fx.evaluate("[...document.querySelectorAll('[data-group=costTitle], [data-cost=result], [data-cost=result] .hl-metrics, [data-cost=result] dd')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the itemized five-trial usage view fits 360px');
    await type('[data-cost=ids]','');
    await click('[data-cost=read]');
    await expect("!!document.querySelector('[data-group=costJobs]')",'clearing extra IDs and explicitly refreshing retains the current plan');
    await fx.evaluate("document.querySelector('[data-cost=result]').scrollIntoView({block:'center'})");
    await screenshot('costs-stock-mobile');
    await click('[data-group=costTitle] summary');
    await fx.evaluate("document.querySelector('.hl-brief-result').scrollIntoView({block:'start'})");
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief-modes,.hl-brief,.hl-set-item,.hl-brief-result,.hl-brief .hl-field')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the actual shortlist is readable in a narrow dialog');
    const back=async()=>{
      await click('[data-section=brief]');
      if (await fx.evaluate("document.querySelector('.hl-brief [name=id]')?.value")!==briefId) throw Error('Lookup lost the set identity');
      await click(run);
      if (!await fx.waitForEval(ready,200)) throw Error('Unable to reopen shortlist');
    };
    for (const item of initial.items) {
      if (!['idle','walk','run','turn','stop'].includes(item.activity)) throw Error('Unexpected action');
      const row='.hl-set-item[data-activity='+item.activity+']';
      const start=Date.now();
      await click(row+' [data-view=clip]');
      await expect("document.querySelector('.hl-meta')?.textContent.includes("+JSON.stringify(item.sha256)+") && document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==="+JSON.stringify(String(item.candidate)),
        item.activity+' opens its own exact generation ordinal and digest');
      await back();
      await click(row+' [data-view=trial]');
      await expect("!!document.querySelector('.hl-audition') && document.querySelector('.hl-pane')?.textContent.includes("+JSON.stringify(item.audition)+")",
        item.activity+' opens its own original CPU trial');
      await back();
      console.log('SET navigation',item.activity,Date.now()-start,'ms');
      if (item.activity==='idle') await fx.resize(1280,900);
    }
    await click('[data-mode=set]');
    await type('.hl-brief [name=effort]','stock');
    for (let attempt=1;attempt<=2;attempt++) {
      await click(run);
      await expect(ready,'stock-only preset reopens all five completed trials on run '+attempt);
      ok(await fx.evaluate("document.querySelector('[data-group=briefId] input')?.value==="+JSON.stringify(briefId)+
        " && !document.querySelector('[data-draft=brief]') && [...document.querySelectorAll('.hl-brief-result dd')].map(e=>e.textContent).join()==='0 / 0,0 / 0,5 / 5,0 / 0'"),
        'the same set retains its exact ID, exhausted trials and zero generation on run '+attempt);
    }
    await captureShortlist(fx,screenshot);
    const more=await read('brief',{brief:{id:briefId}});
    ok(more.executed===false && more.stage==='shortlist' && !more.next &&
      JSON.stringify(more.items)===JSON.stringify(initial.items) && JSON.stringify(more.budget)===JSON.stringify(initial.budget),
      'repeating the preset preserves all five original assignments, references, hashes and limits');
    ok(more.step===initial.step && more.budget.used.auditions===5 && more.budget.used.frameSteps===0 &&
      more.budget.used.generations===0 && (await read('list')).total===baseHistory.total &&
      JSON.stringify((await read('tracks')).tracks)===JSON.stringify(baseTracks.tracks),
      'clip navigation and repeat lookups leave history, budget and track selections unchanged');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch (e) {
    if (fx) console.error('SET session status', {browser:fx.browser?.exitCode,server:fx.server?.exitCode});
    suite.fail(e.message);
  } finally {
    if (fx) await fx.close();
  }
  suite.done({exit:true});
})();
