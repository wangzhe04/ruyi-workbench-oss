'use strict';
// Opt-in test of a synthetic job, two local PCM fixtures and timed cues. No
// microphone access, transcription, provider requests or generation calls.
require('../lib/self-isolate-home.js');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {startBrowserFixture}=require('../lib/browser-fixture');
const {createRunner}=require('../lib/harness');
const {controls}=require('./hyperlink-browser-utils');
const [registry,job]=process.argv.slice(2);
const suite=createRunner('HYPERLINK SOUND LIVE BROWSER');
const {ok}=suite;

(async()=>{
  let fx;
  try {
    if (!path.isAbsolute(registry||'') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        !/^[a-f0-9]{32}$/.test(job)) {
      throw Error('Usage: node dev-harness/live/hyperlink-sound.browser.js <isolated-test-registry> <test-generation-id>');
    }
    fx=await startBrowserFixture({
      ok,prefix:'ruyi-hl-sound-',
      config:{newLook:false,stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',
        autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f) {
        execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,job,'--sound-fixture','--beat-fixture'],
          {encoding:'utf8',windowsHide:true,timeout:120000});
      },
      async prepare(f) {
        const r=await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=r.json.session.id;
      }
    });
    const {click,type,expect,screenshot}=controls(fx,ok);
    const query=async (action,fields={})=>{
      const r=await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action,...fields});
      if (!r?.json?.ok) throw Error('Test project '+action+' failed '+(r?.json?.code||''));
      return r.json;
    };
    const media=await query('media');
    const silent=media.items.find(m=>m.cueCount===0), tones=media.items.find(m=>m.type==='audio' && m.cueCount===3);
    const subtitles=media.items.find(m=>m.type==='subtitle' && m.cueCount===3);
    if (!silent || !tones) throw Error('Missing PCM activity or silence');
    ok(media.total===3 && subtitles?.precision==='cue' && subtitles.durationMs===9000,'an independent three-cue clock is registered');
    ok(silent.sha256!==tones.sha256 && [silent,tones].every(m=>m.type==='audio' &&
      m.precision==='energy' && m.durationMs===5000 && m.profile==='asset'),'WAV registration exposes two different local clocks');
    const initial=await query('list');
    const track='[data-group=selectVersion]',add='[data-group=addMedia]';
    const downloads=path.join(fx.root,'test-downloads');
    fs.mkdirSync(downloads,{recursive:true});
    await fx.cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated sound thread is active');
    if (!await fx.evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await click('#hyperlinkProjectBtn');
    await click('.hl-entry[data-candidate="2"]');
    await click(track+' summary');
    await type(track+' input','sound');
    await click(track+' form button');
    await click(track+' .primary');
    await click(track+' .hl-stack .hl-stack button:not(.primary)');
    await expect("document.querySelector('.hl-revision input')?.value==='1'",'the original motion is saved alone');
    await click(add+' summary');
    await expect("document.querySelector('[data-group=addMedia] select')?.options.length===3",'both WAVs and the timed cues are listed in the picker');
    const pickSound=async m=>fx.evaluate("(()=>{const p=document.querySelector('[data-group=addMedia] select');p.value="+
      JSON.stringify(m.ref)+";p.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await pickSound(silent);
    ok(await fx.evaluate("document.querySelector('[data-group=addMedia]').innerText.includes('未检测到可用的声音活动')"),
      'silence explicitly warns that alignment is unavailable');
    await pickSound(tones);
    ok(await fx.evaluate("['声音活动估计','3 个声音片段','5000'].every(t=>document.querySelector('[data-group=addMedia]').innerText.includes(t))"),
      'the picker distinguishes three sound regions from the full five-second duration');
    await click(add+' form button');
    await expect("document.querySelectorAll('.hl-cues [aria-pressed]').length===3 && document.querySelector('.hl-revision input')?.value==='2'",
      'all three estimated regions can be inspected on the saved timeline');
    const read=revision=>query('timeline',{track:'sound',revision});
    const before=await read(2);
    ok(before.tracks[1].sha256===tones.sha256 && before.tracks[1].precision==='energy' &&
      before.tracks[1].cues.map(c=>[c.sourceStartMs,c.sourceEndMs].join('-')).join()==='600-1000,1800-2200,3000-3400',
      'the actual PCM clock recovers the three expected source intervals');
    await fx.resize(390,866);
    await click('[data-group=orchestrate] summary');
    await click('[data-preview=suggestion]');
    ok(await fx.evaluate("document.querySelectorAll('.hl-event-preview li').length===9 && ['声音活动估计','声音开始','声音间隔','声音结束','手势提示'].every(t=>document.querySelector('.hl-proposals').innerText.includes(t)) && !/开口|对白|转写|语音|逐字/.test(document.querySelector('[data-group=orchestrate]').innerText) && [...document.querySelectorAll('.hl-proposals,.hl-suggest,.hl-event-preview,.hl-channel')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'Chinese narrow preview includes nine estimated sound events and makes no speech claims');
    ok((await query('selected',{track:'sound'})).revision===2 && !(await read(2)).events.length,
      'preview persists no events or versions');
    await fx.evaluate("document.querySelector('.hl-proposals').scrollIntoView({block:'start'})");
    await screenshot('sound-events-mobile');
    await click('.hl-proposals .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='3' && document.querySelectorAll('.hl-events button').length===9 && document.querySelector('.hl-published')?.innerText.includes('声音活动估计')",
      'one confirmation publishes the sound plan and its precision');
    const published=await read(3);
    ok(published.events.every(e=>e.lane==='sound') && published.events.map(e=>e.event).join()===
      'sound_start,gesture,sound_pause,sound_start,gesture,sound_pause,sound_start,gesture,sound_end' &&
      published.events.map(e=>e.atMs).join()==='600,800,1000,1800,2000,2200,3000,3200,3399',
      'sound lane uses the measured timestamps, pauses and gesture estimates');
    ok(await fx.evaluate("document.querySelectorAll('.hl-events button[title=sound_start]').length===3 && document.querySelector('.hl-events button[title=sound_end]').innerText.includes('声音结束')"),
      'the saved sound lane is localized without changing event codes');
    await click('[data-group=orchestrate] summary');
    await expect("document.querySelector('.hl-proposals')?.innerText.includes('没有新的事件') && !document.querySelector('[data-preview=suggestion]')",
      'publishing cannot duplicate existing sound events');
    await click('.hl-history-action button');
    await click('.hl-history-action .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='4' && !document.querySelector('.hl-events') && !!document.querySelector('.hl-cues')",
      'undo restores unshifted motion with sound intact');
    const collect='[data-add-point]',preview='.hl-points form button',tolerance='.hl-points input';
    const edge=async value=>fx.evaluate("(()=>{const s=document.querySelector('.hl-pair select');s.value="+
      JSON.stringify(value)+";s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await click('.hl-cues [aria-pressed]');
    await type('.hl-pair input',1);
    await click(collect);
    ok(await fx.evaluate("document.querySelector('.hl-points form button').disabled && document.querySelectorAll('.hl-points li').length===1"),
      'the first collected point is local and cannot be submitted alone');
    await click(collect);
    ok(await fx.evaluate("document.querySelector('.hl-points [role=status]').innerText.includes('只能使用一次') && document.querySelectorAll('.hl-points li').length===1"),
      'a repeated source frame is rejected without dropping previous points');
    await edge('end');
    await type('.hl-pair input',12);
    await click(collect);
    ok(await fx.evaluate("document.querySelector('.hl-points form button').disabled && document.querySelector('.hl-points [role=status]').innerText.includes('17 毫秒') && document.querySelector('.hl-points input').value==='0'"),
      'a 33 ms mismatch requires at least 17 ms error and never silently changes tolerance');
    await click('[data-check-points]');
    await expect("document.querySelectorAll('.hl-conflicts [data-lock=none] [data-outside=true]').length===2 && ['583','+16 毫秒','-17 毫秒','声音活动估计','可整体平移'].every(t=>document.querySelector('.hl-conflicts').innerText.includes(t))",
      'an infeasible pair shows both signed errors at the best legal shift');
    ok(await fx.evaluate("!document.querySelector('.hl-points .primary') && document.querySelector('.hl-points input').value==='0' && [...document.querySelectorAll('.hl-conflicts,.hl-conflicts .hl-channel,.hl-conflicts .hl-line')].every(n=>n.scrollWidth<=n.clientWidth+1)") &&
      (await query('selected',{track:'sound'})).revision===4,
      'mobile conflict inspection never changes the tolerance or the selected revision');
    await type(tolerance,17);
    await click(preview);
    await expect("!!document.querySelector('.hl-points .primary') && ['583','+16 毫秒','-17 毫秒'].every(t=>document.querySelector('.hl-points .hl-proposal-preview')?.innerText.includes(t))",
      'two points move a single clip by 583 ms and disclose both signed errors');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-points,.hl-points .hl-line,.hl-points .hl-group,.hl-points .hl-proposal-preview')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'per-point results fit the narrow sound layer');
    await type(tolerance,16);
    ok(await fx.evaluate("!document.querySelector('.hl-points .primary') && document.querySelector('.hl-points form button').disabled"),
      'changing the tolerance invalidates a previous approval');
    await click('[data-check-points]');
    await expect("document.querySelectorAll('.hl-conflicts [data-outside=true]').length===1 && document.querySelectorAll('.hl-conflicts [data-outside=false]').length===1 && document.querySelector('.hl-conflicts [data-outside=false]').innerText.includes('+16 毫秒')",
      'a point at the exact tolerance is retained and clearly distinguished from an overrun');
    await click('.hl-conflicts [data-adjust-point="12"]');
    await type('.hl-adjust-point input',13);
    await click('.hl-adjust-point button[type=submit]');
    ok(await fx.evaluate("!document.querySelector('.hl-conflicts, .hl-points .primary') && !document.querySelector('.hl-points form button').disabled && document.querySelector('.hl-points input').value==='16' && document.querySelector('.hl-points li:nth-child(2)').innerText.includes('源帧 13')"),
      'correcting a pending frame clears stale errors without submitting it or increasing tolerance');
    await click('.hl-points li:nth-child(2) button');
    await type('.hl-pair input',13);
    await click(collect);
    await type(tolerance,0);
    await click(preview);
    await expect("!!document.querySelector('.hl-points .primary') && document.querySelector('.hl-points .hl-proposal-preview').innerText.includes('最大误差 0 毫秒')",
      'an exact replacement pair previews zero error');
    ok((await query('selected',{track:'sound'})).revision===4,'no preview has modified the track');
    await fx.evaluate("document.querySelector('.hl-points').scrollIntoView({block:'start'})");
    await screenshot('sound-points-mobile');
    await click('.hl-points .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='5' && document.querySelector('.hl-published')?.innerText.includes('最大误差 0 毫秒') && !document.querySelector('.hl-events')",
      'one confirmation publishes the shift without adding markers');
    const aligned=await read(5);
    ok(aligned.tracks[0].atMs===567 && aligned.tracks[1].atMs===0 && aligned.suggestion.mode==='anchors' &&
      aligned.suggestion.precision==='energy' && aligned.suggestion.anchors.map(a=>a.frameMs).join()==='600,1000',
      'saved evidence binds the original source boundaries and leaves audio in place');
    await click('.hl-published [data-group=pointTimes] summary');
    ok(await fx.evaluate("document.querySelectorAll('.hl-published li').length===2 && !document.querySelector('.hl-published').innerText.includes('手势')"),
      'published timing evidence lists both points without suggesting gestures');
    await click('.hl-history-action button');
    await click('.hl-history-action .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='6' && !!document.querySelector('.hl-cues')",
      'multi-point undo creates a new revision');
    ok((await read(6)).tracks[0].atMs===0 && (await read(5)).tracks[0].atMs===567,
      'undo keeps the published shift in history while restoring the original clip');
    await fx.resize(1240,900);
    await click('.hl-cues [aria-pressed]');
    await type('.hl-pair input',1);
    await click('.hl-pair button');
    await expect("!!document.querySelector('[data-group=cueIntervals] .primary') && document.querySelector('.hl-pair')?.innerText.includes('声音边界')",
      'a measured sound boundary can be previewed as a manual sync point');
    await click('[data-group=cueIntervals] .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='7' && ['声音活动估计','声音边界 600','567'].every(t=>document.querySelector('.hl-anchor')?.innerText.includes(t))",
      'manual alignment moves the motion by 567 ms and retains sound evidence');
    await click('.hl-cues [aria-pressed]');
    await type('.hl-pair input',0);
    await click(collect);
    await edge('end');
    await type('.hl-pair input',12);
    await click(collect);
    await click(preview);
    await expect("document.querySelectorAll('.hl-conflicts [data-lock=manual] [data-outside=true]').length===2 && ['保护手动对齐','最大误差 33 毫秒','最低 0 毫秒','-33 毫秒'].every(t=>document.querySelector('.hl-conflicts').innerText.includes(t))",
      'an existing manual point holds the motion despite zero error in the free solution');
    ok(!await fx.evaluate("!!document.querySelector('.hl-points .primary')") &&
      (await query('selected',{track:'sound'})).revision===7 && (await read(7)).tracks[0].atMs===567,
      'conflicts leave the earlier manual point and revision intact');
    await click('[data-download=track]');
    const file=path.join(downloads,'HyperLink-sound-r7.json');
    for (let retry=0;retry<100 && !fs.existsSync(file);retry++) await new Promise(resolve=>setTimeout(resolve,100));
    const raw=fs.readFileSync(file,'utf8'),manifest=JSON.parse(raw);
    const audio=manifest.assets.find(a=>a.type==='audio');
    ok(audio?.sha256===tones.sha256 && /^[a-f0-9]{64}$/.test(audio.timingSha256) && manifest.anchor?.sourceFrame===1 &&
      !raw.includes('fixture.wav') && !raw.includes(fx.root),'manifest binds sound source and clock without audio bytes or local paths');
    await click('[data-group=restoreTrack] summary');
    const {root}=await fx.cdp.send('DOM.getDocument');
    const {nodeId}=await fx.cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-group=restoreTrack] input[type=file]'});
    await fx.cdp.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    await expect("document.querySelector('.hl-restore input')?.value==='sound_copy'",'the WAV anchor manifest proposes a different track');
    await click('.hl-restore button');
    await click('[data-group=restoreTrack] .primary');
    await click('[data-group=restoreTrack] .hl-restore + .hl-stack button:not(.primary)');
    await expect("document.querySelector('.hl-track input')?.value==='sound_copy' && document.querySelector('.hl-revision input')?.value==='1' && document.querySelector('.hl-anchor')?.innerText.includes('声音边界 600') && document.querySelectorAll('.hl-cues [aria-pressed]').length===3",
      'rebinding rechecks the local clock and restores the sound alignment');
    ok((await query('list')).total===initial.total && (await read(3)).events.length===9,
      'timing edits introduce no tools or generated media and preserve published history');
    // A separate registered timing source adds no transcript text to the UI.
    await click(add+' summary');
    await expect("document.querySelector('[data-group=addMedia] select')?.options.length===3",'the rebound copy can add another clock');
    await pickSound(subtitles);
    await click(add+' form button');
    await expect("document.querySelector('.hl-revision input')?.value==='2' && document.querySelectorAll('.hl-cues [aria-pressed]').length===6",
      'a local copy contains three sound regions and three subtitle cues');
    const mediaHead=(await query('selected',{track:'sound_copy'})).revision;
    const planner='[data-group=beatPlan]',run='.hl-beats button[type=submit]';
    const pickClock=async n=>fx.evaluate("(()=>{const s=document.querySelector('[data-group=beatPlan] select');s.value=String("+n+");s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await click(planner+' summary');
    await expect("document.querySelector('[data-group=beatPlan] select')?.options.length===2 && document.querySelectorAll('.hl-beats [data-beat]').length===2",
      'two independent timing sources are available for user-selected beats');
    await pickClock(2);
    await click('[data-demo=beats]');
    await click(run);
    await expect("!!document.querySelector('[data-apply=beats]') && ['字幕时间码','270 帧','源帧 0–44','源帧 45–98','源帧 99–143','源帧 144–269','右·摆手示停','迈一步','右·放下手','抬头'].every(t=>document.querySelector('.hl-beat-result').innerText.includes(t))",
      'a four-beat performance maps to absolute source frames 0, 45, 99 and 144');
    ok(await fx.evaluate("!document.querySelector('.hl-dialog').textContent.includes('Private cue') && !document.querySelector('.hl-beats [data-draft]')") &&
      (await query('selected',{track:'sound_copy'})).revision===mediaHead,
      'the read-only plan discloses neither subtitle text nor a write path');
    await fx.evaluate("document.querySelector('.hl-beat-result').scrollIntoView({block:'center'})");
    await screenshot('beat-preview-desktop');
    await fx.resize(390,866);
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-beats,.hl-beat-row,.hl-beat-result,.hl-beat-result li,.hl-beat-result .hl-channel')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the 4-beat choices and timing details fit a narrow viewport');
    await fx.evaluate("document.querySelector('.hl-beat-result').scrollIntoView({block:'start'})");
    await screenshot('beat-preview-mobile');
    await click('[data-apply=beats]');
    await expect("document.querySelector('.hl-sequence [name=preset]')?.value==='beats' && document.querySelector('.hl-sequence [name=effort]').value==='stock' && document.querySelector('.hl-sequence [name=auditions]').value==='1' && !document.querySelector('.hl-estimate')",
      'handoff opens a stock-only scratch preset without running a preflight');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-sequence [name=activity]')].map(n=>n.value).join()==='interaction,step,interaction,interaction' && [...document.querySelectorAll('.hl-sequence [data-phase=\"2\"] [name^=steps]')].map(n=>n.readOnly && n.value).join()==='1,1' && document.querySelector('.hl-sequence [data-phase=\"4\"] [name=gesture]').value==='look-up'"),
      'step count is fixed to one and a head-only gesture keeps no hand');
    ok(await fx.evaluate("document.querySelector('.hl-sequence [name=wholeStepsMin]').value==='1' && document.querySelector('.hl-sequence [name=wholeStepsMax]').value==='1'"),
      'the total step cap is preserved independently of the single-step phase');
    await click('[data-group=beatOrigins] summary');
    ok(await fx.evaluate("document.querySelector('[data-group=beatOrigins]').innerText.includes('源帧 144–269') && !document.querySelector('.hl-brief').textContent.includes('Private cue')"),
      'the timed preset retains the original frame evidence without source text');
    await click('.hl-sequence .primary');
    await expect("document.querySelector('.hl-brief-result')?.innerText.includes('未找到匹配的 270 帧整片') && !document.querySelector('[data-draft=brief]')",
      'a stock-only plan without a full-length match explains the exact length needed');
    await type('.hl-sequence [name=wholeStepsMin]',2);
    await click('.hl-sequence .primary');
    ok(await fx.evaluate("document.activeElement.matches('[name=wholeStepsMin]') && !document.querySelector('.hl-estimate')"),
      'inverted total step limits stay local');
    await type('.hl-sequence [name=wholeStepsMin]',1);
    await type('.hl-sequence [name=wholeStepsMax]',3);
    await type('.hl-sequence [name=preset]','free');
    await expect("document.querySelector('.hl-sequence [name=preset]')?.value==='free' && document.querySelectorAll('.hl-sequence [data-phase]').length===2",
      'the independent free sequence remains accessible');
    await type('.hl-sequence [name=effort]','reuse');
    await type('.hl-sequence [data-phase="1"] [name=gesture]','left:point');
    await type('.hl-sequence [name=auditions]',4);
    await type('.hl-sequence [name=preset]','beats');
    ok(await fx.evaluate("document.querySelector('.hl-sequence [name=auditions]').value==='1' && document.querySelectorAll('.hl-sequence [data-phase]').length===4 && document.querySelector('.hl-sequence [name=wholeStepsMax]').value==='3'"),
      'switching back into the timed preset retains its original budget');
    await click('[data-section=timeline]');
    await click(planner+' summary');
    await expect("document.querySelector('[data-group=beatPlan] select')?.options.length===2",'the copied timeline reopens with both sources intact');
    await pickClock(1);
    await click(run);
    await expect("!!document.querySelector('[data-apply=beats]') && ['声音活动估计','说话人和语义未知','84 帧','源帧 0–35','源帧 36–83'].every(t=>document.querySelector('.hl-beats').innerText.includes(t))",
      'energy timing uses the last audible boundary at 3400 ms and never claims word precision');
    await type('.hl-beats [data-beat="2"] [name=offsetMs]',1000);
    ok(!await fx.evaluate("!!document.querySelector('[data-apply=beats]')"),'changing the offset invalidates the old handoff');
    await click(run);
    await expect("!!document.querySelector('.hl-beat-result [data-issue=short]') && document.querySelector('.hl-beat-result').innerText.includes('第 2 拍')",
      'a short final phase points to the second beat without moving it');
    await click('.hl-beat-result button');
    ok(await fx.evaluate("document.activeElement.matches('.hl-beats [name=endMs]') && document.querySelector('.hl-beats [data-beat=\"2\"] [name=offsetMs]').value==='1000'"),
      'correction opens the end time control while retaining the original input');
    await type('.hl-beats [name=endMs]',2600);
    await type('.hl-beats [data-beat="2"] [name=offsetMs]',-200);
    await type('.hl-beats [data-beat="2"] [name=action]','left:wave');
    await click(run);
    await expect("document.querySelector('[data-apply=beats]')?.innerText.includes('替换') && document.querySelector('.hl-beat-result').innerText.includes('60 帧')",
      'explicit project end and offset make a 60-frame request and disclose replacement of the timed preset');
    await click('[data-apply=beats]');
    ok(!await fx.evaluate("!!document.querySelector('.hl-sequence [name=wholeStepsMax]')"),
      'a new draft without step beats inherits no global step limits');
    await type('.hl-sequence [name=preset]','free');
    ok(await fx.evaluate("document.querySelector('.hl-sequence [name=effort]').value==='reuse' && document.querySelector('.hl-sequence [name=auditions]').value==='4' && document.querySelector('.hl-sequence [data-phase=\"1\"] [name=gesture]').value==='left:point'"),
      'the existing custom preset and its budget survive timed draft replacement');
    await type('.hl-sequence [name=preset]','beats');
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && !!document.querySelector('[data-group=briefId] input')",
      'the timed plan can explicitly preflight a matching take without executing a tool');
    const id=await fx.evaluate("document.querySelector('[data-group=briefId] input').value");
    const report=await query('brief',{brief:{id}});
    ok(report.executed===false && report.stage==='audition' && report.sequence.frames===60 &&
      report.sequence.phases[1].gesture==='wave' && report.sequence.phases[1].hand==='left' &&
      report.budget.limits.auditions===1 && report.budget.limits.generations===0 && !report.estimate.frameSteps &&
      Object.values(report.budget.used).every(n=>n===0),'the real stock preflight retains the selected hand and zero model workload');
    ok((await query('list')).total===initial.total && (await query('selected',{track:'sound_copy'})).revision===mediaHead &&
      (await query('selected',{track:'sound'})).revision===7,'neither timeline nor tool history changes during timed planning');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch (e) { suite.fail(e.message); }
  finally { if (fx) await fx.close(); }
  suite.done({exit:true});
})();
