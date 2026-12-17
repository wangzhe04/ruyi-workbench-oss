'use strict';
// Opt-in test of an existing synthetic job and two local PCM fixtures. No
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
      config:{stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',
        autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f) {
        execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,job,'--sound-fixture'],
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
    const silent=media.items.find(m=>m.cueCount===0), tones=media.items.find(m=>m.cueCount===3);
    if (!silent || !tones) throw Error('Missing PCM activity or silence');
    ok(media.total===2 && silent.sha256!==tones.sha256 && [silent,tones].every(m=>m.type==='audio' &&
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
    await expect("document.querySelector('[data-group=addMedia] select')?.options.length===2",'both WAVs are listed in the picker');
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
    await fx.resize(1240,900);
    await click('.hl-cues [aria-pressed]');
    await type('.hl-pair input',1);
    await click('.hl-pair button');
    await expect("!!document.querySelector('[data-group=cueIntervals] .primary') && document.querySelector('.hl-pair')?.innerText.includes('声音边界')",
      'a measured sound boundary can be previewed as a manual sync point');
    await click('[data-group=cueIntervals] .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='5' && ['声音活动估计','声音边界 600','567'].every(t=>document.querySelector('.hl-anchor')?.innerText.includes(t))",
      'manual alignment moves the motion by 567 ms and retains sound evidence');
    await click('[data-download=track]');
    const file=path.join(downloads,'HyperLink-sound-r5.json');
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
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch (e) { suite.fail(e.message); }
  finally { if (fx) await fx.close(); }
  suite.done({exit:true});
})();
