'use strict';
// Opt-in only. The supplied test registry must contain a completed two-take
// generation (only take 2 reviewed), its downstream composition and optionally
// a separate full-length review of take 1 for a dual-player check. All
// selections, markers and plans belong to the disposable fixture project.
// No fetch shims, provider credentials, resubmission or editor calls.
require('../lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {startBrowserFixture} = require('../lib/browser-fixture');
const {controls} = require('./hyperlink-browser-utils');
const {createRunner} = require('../lib/harness');
const [registry,...jobs] = process.argv.slice(2);
const paired=jobs.length===3;
const suite = createRunner('HYPERLINK LIVE BROWSER');
const {ok} = suite;

(async () => {
  let fx;
  try {
    if (!path.isAbsolute(registry || '') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        ![2,3].includes(jobs.length) || jobs.some(id=>!/^[a-f0-9]{32}$/.test(id))) {
      throw Error('Usage: node dev-harness/live/hyperlink-project.browser.js <absolute-test-registry> <generation-id> <composition-id> [review-id]');
    }
    fx = await startBrowserFixture({
      ok,prefix:'ruyi-hl-live-',
      config:{newLook:false,stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',
        autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f) {
        const out = execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,...jobs,'--subtitle-fixture'],
          {encoding:'utf8',windowsHide:true,timeout:120000});
        const {masters,previews}=JSON.parse(out.trim().split('\n').at(-1));
        if (masters!==3 || previews!==(paired?2:1)) throw Error('Unexpected master or review count');
      },
      async prepare(f) {
        const result = await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=result.json.session.id;
      }
    });
    const {click,type,expect,screenshot}=controls(fx,ok);
    const first='.hl-entry[data-candidate="1"]',second='.hl-entry[data-candidate="2"]';
    const track='[data-group=selectVersion]', plan='[data-group=createPlan]';
    const downloads=path.join(fx.root,'test-downloads');
    fs.mkdirSync(downloads,{recursive:true});
    await fx.cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated thread is active');
    if (!await fx.evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await expect("!!document.querySelector('#hyperlinkProjectBtn')?.getClientRects().length",'project entry is visible in the artifact panel');
    await click('#hyperlinkProjectBtn');
    await expect("document.querySelectorAll('.hl-entry').length===3",'real receipts loaded through authenticated project route');
    await click('.hl-search [type=search]');
    await type('.hl-search [type=search]','no-such-clip-in-this-fixture');
    await fx.enter();
    await expect("!!document.querySelector('.hl-empty') && document.activeElement.matches('.hl-search [type=search]')",
      'an empty result restores focus to the replacement search field');
    await click('.hl-empty button');
    await expect("document.querySelectorAll('.hl-entry').length===3 && document.activeElement.matches('.hl-search [type=search]')",
      'clearing a filter keeps keyboard focus in the dialog');
    await click(first);
    ok(await fx.evaluate("!!document.querySelector('.hl-player')")===(paired),'take 1 only uses its own review');
    await click(second);
    const hash=await fx.evaluate("document.querySelector('.hl-meta code:nth-of-type(2)').textContent.trim().split(' ').at(-1)");
    await click('[data-download=master]');
    await expect("document.querySelector('.hl-download')?.textContent.includes('.npz')",'candidate has been rechecked before requesting a download');
    const npz=path.join(downloads,'Ruyi-'+jobs[0].slice(0,8)+'-2.npz');
    for (let retry=0;retry<100 && !fs.existsSync(npz);retry++) await new Promise(resolve=>setTimeout(resolve,100));
    if (!fs.existsSync(npz)) throw Error('candidate download missing');
    ok(createHash('sha256').update(fs.readFileSync(npz)).digest('hex')===hash,'downloaded NPZ is byte-identical to the reviewed candidate');
    await screenshot('master');
    await click('.hl-player button');
    await expect("document.querySelector('.hl-player video')?.readyState>=2",'take 2 serves and decodes its bound local review');
    await expect("document.activeElement.matches('.hl-player-controls button:nth-of-type(2)')",
      'loading the review explicitly places focus on Play');
    await click('.hl-player-controls button:nth-of-type(3)');
    await click('.hl-media .hl-tools button');
    await screenshot('preview');
    await click('[data-go=align]');
    await expect("!!document.querySelector('.hl-timeline .hl-stack button') && !document.querySelector('.hl-channel')",
      'unassigned frame prompts for the correct track');
    await click('.hl-timeline .hl-stack button');
    await expect("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2'",'frame shortcut returns to the correct master');
    await click(track+' summary');
    await type(track+' input','walk');
    await click(track+' form button');
    await expect("!!document.querySelector('[data-group=selectVersion] .primary')",'new track can be explicitly selected');
    await click(track+' .primary');
    await expect("!!document.querySelector('[data-group=selectVersion] .hl-stack .hl-stack button:not(.primary)')",'track selection recorded');
    await click(track+' .hl-stack .hl-stack button');
    await expect("!!document.querySelector('[data-group=addMarker]') && document.querySelector('.hl-revision input').value==='1'",
      'first revision starts with a timeline');
    await expect("document.querySelector('.hl-timeline .hl-meta:not([open]) code')?.textContent.startsWith('rlink:') && !document.querySelector('.hl-timeline .hl-meta summary').textContent.includes('rlink:')",
      'the full primary reference is available on demand and stays out of the compact timeline');
    await click('[data-group=addMarker] summary');
    await type('[data-group=addMarker] input[type=number]',322);
    await click('[data-group=addMarker] form button');
    await expect("document.querySelector('.hl-events button')?.textContent.includes('0.322') && document.querySelector('.hl-revision input').value==='2'",
      'event persisted at 322 ms in revision 2');
    await screenshot('timeline');
    await click('[data-section=library]');
    await expect("document.querySelectorAll('.hl-entry').length===3",'library can be reopened');
    await click(second);
    await click('.hl-pinning button');
    await click(first);
    ok(await fx.evaluate("document.querySelector('.hl-entry[data-candidate=\"2\"] .hl-role')?.textContent==='A' && document.querySelector('.hl-entry[data-candidate=\"1\"] .hl-role')?.textContent==='B'"),
      'left rail marks both candidate identities');
    await click('.hl-pinning .primary');
    await expect("!!document.querySelector('[data-group=rebuild]') && !!document.querySelector('.hl-player')==="+paired,
      'playback is offered only if both candidates have bound coverage');
    if (paired) {
      await click('.hl-player button');
      await expect("document.querySelectorAll('.hl-players video').length===2",'both distinct reviews are loaded');
      const players="Array.from(document.querySelectorAll('.hl-players video'))";
      await click('.hl-player-controls button:nth-of-type(2)');
      await expect(`((a,b)=>!a.paused && !b.paused && a.currentTime>.10 && b.currentTime>.10 &&
        Math.abs(a.currentTime-b.currentTime)<1/30)(...${players})`,'both videos play within one source frame');
      await click('.hl-player-controls button:nth-of-type(2)');
      await expect(`${players}.every(v=>v.paused && !v.seeking &&
        Math.abs(v.currentTime*30-Number(document.querySelector('.hl-scrub').value))<.05)`,
        'pause snaps the players to a shared source frame');
      await type('.hl-jump input',17);
      await fx.evaluate(`(()=>{
        window.paintedFrames=[];
        ${players}.forEach((v,i)=>v.requestVideoFrameCallback((_,meta)=>window.paintedFrames[i]=meta.mediaTime));
      })()`);
      await click('.hl-jump button');
      await expect(`[0,1].every(i=>Math.abs(window.paintedFrames[i]*30-17)<.05)`,
        'both decoded frame callbacks report the requested frame 17');
      await screenshot('dual-sync');
      await fx.resize(390,844);
      await expect(`(()=>{const strip=document.querySelector('.hl-list').getBoundingClientRect();
        return [1,2].every(n=>{const b=document.querySelector('.hl-entry[data-candidate="'+n+'"]').getBoundingClientRect();
          return b.left>=strip.left-1 && b.right<=strip.right+1;});})()`,
        'both chosen candidates remain fully visible after changing to a narrow view');
      await fx.resize(1280,900);
      await click('.hl-player-controls button:first-child');
      await expect(`${players}.every(v=>!v.seeking && Math.abs(v.currentTime*30-16)<.05)`,
        'previous frame moves both real players together');
      await click('.hl-player-controls button:nth-of-type(3)');
      await expect(`${players}.every(v=>!v.seeking && Math.abs(v.currentTime*30-17)<.05)`,
        'next frame returns both real players to frame 17');
    }
    await click('[data-choice=A]');
    ok(await fx.evaluate("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.activeElement.dataset.download==='master'"),
      'choosing A returns to its delivery controls without changing the track');
    await click(first);
    await click('.hl-pinning .primary');
    await expect("!!document.querySelector('[data-choice=B]')",'comparison can be reopened');
    await click('[data-choice=B]');
    ok(await fx.evaluate("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='1' && document.activeElement.dataset.download==='master'"),
      'choosing B targets take 1 for delivery');
    await click('.hl-pinning .primary');
    await expect("!!document.querySelector('[data-group=rebuild]')",'comparison exposes a rebuild plan');
    await click('[data-group=rebuild] summary');
    await click('[data-group=rebuild] button');
    await expect("!!document.querySelector('[data-group=createPlan]') && !!document.querySelector('.hl-jobs li')",
      'recorded composition recognized as a dependency');
    await screenshot('rebuild');
    await expect("document.querySelector('[data-group=createPlan]')?.open && document.querySelector('[data-group=createPlan] input').value==='walk'",
      'rebuild estimate opens the plan form with the unique matching track');
    await click(plan+' form button');
    await expect("!!document.querySelector('[data-group=createPlan] .primary')",'current track matches pinned clip');
    await click(plan+' .primary');
    await expect("!!document.querySelector('[data-group=createPlan] .hl-stack .hl-stack button:not(.primary)') && !document.querySelector('[data-group=createPlan] [role=alert]')",
      'plan has been stored');
    await click(plan+' .hl-stack .hl-stack button');
    await expect("document.querySelector('[data-group=plans]')?.open",'saved plan opens directly by its ID');
    await expect("!!document.querySelector('.hl-jobs li')",'stored plan resolves into jobs');
    await screenshot('plan');
    await click('[data-section=timeline]');
    await expect("document.querySelector('.hl-events button')?.textContent.includes('0.322') && document.querySelector('.hl-revision input').value==='2'",
      'planning preserves the selection revision and event');
    await click('.hl-channel button');
    await expect("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2'",'source clip reopened by its exact track reference');
    await click('[data-group=interval] summary');
    await click('[data-group=interval] .hl-tools button:nth-of-type(2)');
    await expect("document.querySelectorAll('[data-group=interval] .hl-jobs li').length>=2",'impact includes both composition and track');
    await click('[data-section=timeline]');
    await expect("!!document.querySelector('[data-group=addMedia]')",'current revision offers an explicit media layer');
    await click('[data-group=addMedia] summary');
    await expect("!!document.querySelector('[data-group=addMedia] form button')",'registered SRT returned by media route');
    await click('[data-group=addMedia] form button');
    await expect("document.querySelectorAll('.hl-cues [aria-pressed]').length===2 && document.querySelector('.hl-revision input').value==='3'",
      'two timed cues from registered test subtitles appear without subtitle text');
    ok(!await fx.evaluate("document.querySelector('.hl-dialog').textContent.includes('Fixture one')"),'raw subtitle text stays out of the project panel');
    await click('.hl-cues [aria-pressed]');
    ok(await fx.evaluate("document.querySelector('.hl-pair input').value==='1'"),'pinned source frame is retained only for the matching motion');
    await click('.hl-pair button');
    await expect("!!document.querySelector('[data-group=cueIntervals] .primary')",'alignment can be previewed before committing');
    await fx.evaluate("document.querySelector('.hl-pair').scrollIntoView({block:'center'})");
    await screenshot('alignment-preview');
    await click('[data-group=cueIntervals] .primary');
    await expect("document.querySelector('.hl-anchor')?.textContent.includes('567') && document.querySelector('.hl-revision input').value==='4'",
      'cue boundary at 600 ms moves frame 1 to it with a single rounded 567 ms adjustment');
    await fx.evaluate("document.querySelector('.hl-anchor').scrollIntoView({block:'center'})");
    await screenshot('alignment-saved');
    await click('[data-download=track]');
    const file=path.join(downloads,'HyperLink-walk-r4.json');
    for (let retry=0;retry<100 && !fs.existsSync(file);retry++) await new Promise(resolve=>setTimeout(resolve,100));
    if (!fs.existsSync(file)) throw Error('selection manifest was not downloaded');
    const raw=fs.readFileSync(file,'utf8');
    const manifest=JSON.parse(raw);
    ok(manifest.schema==='ruyi.hyperlink.selection.v1' && manifest.assets.length===2 && manifest.layers.length===3 &&
      manifest.anchor?.sourceFrame===1 && !raw.includes('Fixture one') && !raw.includes(fx.root),
      'downloaded manifest contains file identities, timing and the source frame without local paths or subtitle text');
    await click('[data-group=restoreTrack] summary');
    const {root}=await fx.cdp.send('DOM.getDocument');
    const {nodeId}=await fx.cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-group=restoreTrack] input[type=file]'});
    await fx.cdp.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    await expect("document.querySelector('.hl-restore input')?.value==='walk_copy' && document.querySelectorAll('[data-group=restoreTrack] .hl-jobs li').length===2",
      'rebind resolves each registered artifact and proposes a separate track');
    await click('.hl-restore button');
    await expect("!!document.querySelector('[data-group=restoreTrack] .primary')",'no revision is created until a separate confirmation');
    await fx.evaluate("document.querySelector('.hl-restore').scrollIntoView({block:'center'})");
    await screenshot('rebind');
    await click('[data-group=restoreTrack] .primary');
    await expect("!!document.querySelector('[data-group=restoreTrack] .hl-restore + .hl-stack button:not(.primary)') && !document.querySelector('[data-group=restoreTrack] [role=alert]')",
      'second explicit action saves the verified transfer');
    await click('[data-group=restoreTrack] .hl-restore + .hl-stack button');
    await expect("document.querySelector('.hl-track input')?.value==='walk_copy' && document.querySelector('.hl-revision input')?.value==='1' && !!document.querySelector('.hl-anchor') && document.querySelectorAll('.hl-cues [aria-pressed]').length===2",
      'reopened track contains the original cue anchor, layers and timing');
    await type('.hl-track input','walk');
    await click('.hl-track button');
    await expect("document.querySelector('.hl-revision input')?.value==='4' && document.querySelector('.hl-anchor')?.textContent.includes('567')",
      'source track stays at revision 4 with the original timing adjustment');
    await fx.resize(360,740);
    await click('[data-section=library]');
    await click(first);
    await click('.hl-pinning .primary');
    await click('[data-choice=A]');
    ok(await fx.evaluate(`(()=>{
      const a=document.querySelector('.hl-entry[aria-pressed=true]');
      const entry=a.getBoundingClientRect(), rail=a.closest('.hl-list').getBoundingClientRect();
      return a.dataset.candidate==='2' && entry.left>=rail.left-1 && entry.right<=rail.right+1;
    })()`),'mobile rail brings the chosen A into view');
    await screenshot('mobile-choice');
    await click(track+' summary');
    await expect("document.querySelector('[data-group=selectVersion] select')?.options.length>=3",
      'both the source and previously imported copy are listed');
    await type(track+' input','walk');
    await click(track+' form button');
    await click(track+' .hl-stack .hl-stack .hl-tools button:nth-child(2)');
    await expect("document.querySelector('[data-group=selectVersion] input')?.value==='walk_copy2' && !document.querySelector('[data-group=selectVersion] .primary')",
      'save-as on mobile suggests an unused name and requires a new version check');
    await click(track+' form button');
    await click(track+' .primary');
    await click(track+' .hl-stack .hl-stack button:not(.primary)');
    await expect("document.querySelector('.hl-track input')?.value==='walk_copy2' && document.querySelector('.hl-revision input')?.value==='1'",
      'new name saves a separate first revision on mobile');
    await click('[data-group=addMedia] summary');
    await click('[data-group=addMedia] form button');
    await click('[data-group=orchestrate] summary');
    await expect("!!document.querySelector('[data-preview=suggestion]') && document.querySelector('.hl-proposals').textContent.includes('4 个事件')",
      'default pause threshold groups both short subtitle cues without a write');
    await click('[data-preview=suggestion]');
    await expect("document.querySelectorAll('.hl-event-preview li').length===4 && !document.querySelector('.hl-events')",
      'preview shows only proposed events and leaves the timeline unchanged');
    await fx.evaluate("document.querySelector('.hl-proposal-preview').scrollIntoView({block:'center'})");
    await screenshot('proposal-mobile');
    await type('.hl-suggest input[type=number]',200);
    ok(await fx.evaluate("!document.querySelector('.hl-proposals .primary') && !document.querySelector('.hl-proposal-preview')"),
      'changing a threshold discards the earlier preview');
    await fx.evaluate(`(()=>{
      const mode=document.querySelectorAll('.hl-suggest select')[1];
      mode.value='motion';
      mode.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await type('.hl-suggest .hl-field:nth-child(5) input',1);
    await click('.hl-suggest button');
    await click('[data-preview=suggestion]');
    await expect("document.querySelectorAll('.hl-event-preview li').length===6 && document.querySelector('.hl-proposals').textContent.includes('567') && document.querySelector('.hl-proposals').textContent.includes('250') && !document.querySelector('.hl-events')",
      'preview combines a real pause of 250 ms, two gesture cues and a 567 ms motion shift');
    await fx.resize(1280,900);
    await fx.evaluate("document.querySelector('.hl-proposal-preview').scrollIntoView({block:'center'})");
    await screenshot('proposal-motion');
    await click('.hl-proposals .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='3' && document.querySelectorAll('.hl-events button').length===6 && document.querySelector('.hl-published')?.textContent.includes('567')",
      'one confirmation writes all six events and the motion shift as one revision');
    await fx.evaluate("document.querySelector('.hl-published').scrollIntoView({block:'center'})");
    await screenshot('published');
    await click('[data-group=orchestrate] summary');
    await expect("document.querySelector('.hl-proposals')?.textContent.includes('没有新的事件') && !document.querySelector('[data-preview=suggestion]')",
      'existing event timestamps cannot be published twice');
    await click('.hl-history-action button');
    await expect("!!document.querySelector('.hl-history-action .primary') && document.querySelector('.hl-revision input')?.value==='3'",
      'undo first reviews the target revision');
    await click('.hl-history-action .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='4' && document.querySelector('.hl-published')?.textContent.includes('版本 2') && !document.querySelector('.hl-events')",
      'undo restores the unshifted selection as a new revision');
    await type('.hl-revision input',3);
    await click('.hl-revision button');
    await expect("document.querySelectorAll('.hl-events button').length===6 && !document.querySelector('[data-group=orchestrate]')",
      'published revision remains readable after undo');
    await click('.hl-history-action button');
    await click('.hl-history-action .primary');
    await expect("document.querySelector('.hl-revision input')?.value==='5' && document.querySelectorAll('.hl-events button').length===6",
      'an explicit restore copies historical events into a new current revision');
    await click('[data-section=library]');
    await click(second);
    await click('[data-group=catalog] summary');
    await type('.hl-catalog [name=category]','行走');
    await type('.hl-catalog [name=tags]','测试，Studio Walk,studio walk');
    await click('.hl-catalog input[type=checkbox]');
    await click('.hl-catalog button');
    await expect("document.querySelector('[data-group=catalog] summary')?.textContent.includes('★') && document.querySelector('.hl-catalog [name=tags]').value==='测试, Studio Walk'",
      'saving Chinese and English labels deduplicates tags with a single catalog revision');
    await screenshot('catalog');
    await click(first);
    await click('[data-group=catalog] summary');
    ok(await fx.evaluate("!document.querySelector('.hl-catalog input[type=checkbox]').checked && !document.querySelector('.hl-catalog [name=category]').value"),
      'the other candidate in the same generation remains untagged');
    await click('.hl-pinning button:last-child');
    await click('.hl-pinning button:last-child');
    await expect("document.querySelector('.hl-entry[data-candidate=\"1\"] .hl-role')?.textContent==='A'",
      'the first candidate can be pinned as a reference before filtering to another take');
    await type('.hl-search input[type=search]','行走 studio');
    await click('.hl-search [aria-expanded]');
    await click('.hl-advanced input[type=checkbox]');
    await click('.hl-search button');
    await expect("document.querySelectorAll('.hl-entry').length===1 && document.querySelector('.hl-entry').dataset.candidate==='2' && document.querySelector('.hl-labels').textContent.includes('行走')",
      'a new server query matches both the category and a tag on the favorite only');
    await fx.resize(360,740);
    await click('[data-group=catalog] summary');
    await fx.evaluate("document.querySelector('.hl-catalog').scrollIntoView({block:'center'})");
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-catalog, .hl-labels, .hl-delivery')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'saved catalog details fit the mobile candidate view');
    await screenshot('catalog-mobile');
    await click('[data-go=brief]');
    await expect("document.querySelector('.hl-brief [name=reuse]')?.checked && document.activeElement.name==='effort' && !document.querySelector('.hl-estimate')",
      'a direct library shortcut selects one master without launching a preflight');
    await type('.hl-brief [name=effort]','stock');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('[data-match]').length===1 && document.querySelector('.hl-estimate')?.textContent.includes('0 帧步') && !!document.querySelector('[data-draft=brief]')",
      'the stock preset checks one selected master with no generation, repair or preview budget');
    await click('[data-group=briefUsage] summary');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief-result dd')].map(i=>i.innerText).join(',')==='0 / 0,0 / 0,0 / 0,0 / 0,0 / 1,0 / 0'"),
      'the server confirms a single CPU check and no other spend');
    await fx.evaluate("document.querySelector('.hl-brief').scrollTop=0");
    await screenshot('stock-mobile');
    await type('.hl-brief [name=effort]','one');
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-estimate')?.textContent.includes('1440') && document.querySelector('.hl-brief [name=repairs]')?.value==='0'",
      'the one-take preset halves the initial 2880 frame-step maximum and disables repairs');
    await type('.hl-brief [name=effort]','custom');
    ok(await fx.evaluate("!document.querySelector('.hl-estimate') && document.querySelector('.hl-brief [name=samples]').value==='2' && !document.querySelector('.hl-brief [name=frameSteps]').value"),
      'leaving a preset restores the original editable limits');
    await click('.hl-brief [name=reuse]');
    await click('[data-section=timeline]');
    await expect("!!document.querySelector('.hl-revision') && ![...document.querySelectorAll('.hl-track select option')].some(o=>o.value==='library') && document.querySelector('.hl-revision input').value==='5'",
      'catalog-only edits create no track or timeline revisions');
    await click('[data-section=brief]');
    await click('.hl-brief [name=reuse]');
    await click('[data-group=briefAdvanced] summary');
    await click('[name=constrained]');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-brief-result .hl-halt') && !document.querySelector('[data-match]')",
      'requiring absent constraints stops the plan before it can suggest a reusable source');
    await click('[name=constrained]');
    await click('[data-group=briefAdvanced] summary');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('[data-match]').length===1 && document.querySelector('.hl-estimate')?.textContent.includes('2880') && document.querySelector('.hl-brief-result').textContent.includes('尚未')",
      'preflight checks one explicit take and estimates the requested work without claiming constraint verification');
    await click('[data-group=briefUsage] summary');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief, .hl-brief-result, .hl-brief-limit, .hl-nav')].every(n=>n.scrollWidth<=n.clientWidth+1) && [...document.querySelectorAll('.hl-brief-result dd')].every(n=>n.textContent.startsWith('0 / '))"),
      'read-only preflight usage remains zero and fits mobile');
    await fx.evaluate("document.querySelector('.hl-brief-result').scrollIntoView({block:'start'})");
    await screenshot('preflight-mobile');
    await fx.resize(1280,900);
    await click('.hl-brief [name=reuse]');
    await type('.hl-brief [name=query]','Studio Walk');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('[data-match]').length===1 && !!document.querySelector('.hl-estimate')",
      'looking up a newly saved tag finds a single candidate');
    await click('[data-group=briefUsage] summary');
    await fx.evaluate("document.querySelector('.hl-brief').scrollTop=0");
    await screenshot('preflight');
    // Keep the live browser away from the user's system clipboard. Only the
    // final clipboard write is intercepted, after the real route returns.
    await fx.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async write(items){window.testSummary=await (await items[0].getType('text/plain')).text()}}})");
    await click('[data-copy=brief]');
    await expect("window.testSummary?.includes('2880') && window.testSummary.includes('本次未执行任务') && !window.testSummary.includes('Studio Walk') && !window.testSummary.includes('rlink:')",
      'the localized summary reports the live maximum without private search terms or source references');
    await fx.evaluate("delete navigator.clipboard;delete window.testSummary");
    await click('[data-match]');
    await expect("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.querySelector('.hl-meta code:nth-of-type(2)').textContent.endsWith("+JSON.stringify(hash)+")",
      'a preflight match returns to the verified take and exact digest');
    await click('[data-section=brief]');
    await click('[data-group=briefAdvanced] summary');
    const fields='.hl-brief [name=';
    const sources=await fx.evaluate("[...document.querySelector('.hl-brief [name=referenceRef]').options].map(o=>o.value)");
    ok(sources.length===3 && !sources[0] && sources[1]!==sources[2],
      'the reference picker offers the pinned master and the other selected master');
    await click('[name=reuse]');
    await type(fields+'referenceRef]',sources[2]);
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief form [role=alert]')?.textContent.includes('同一份动作') && !document.querySelector('[data-draft=brief]')",
      'a candidate cannot be its own reference');
    await type(fields+'referenceRef]',sources[1]);
    await type(fields+'skeleton]','smplx22');
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief form [role=alert]')?.textContent.includes('骨架不一致') && !document.querySelector('[data-draft=brief]')",
      'the plan asks for a matching reference skeleton');
    await type(fields+'skeleton]','');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelector('.hl-brief-result [data-reference]')?.dataset.reference==="+JSON.stringify(sources[1])+
      " && document.querySelector('[data-match]')?.dataset.match==="+JSON.stringify(sources[2]),
      'the live preflight keeps the first take as an advisory reference and the second as the sole unverified candidate');
    ok(await fx.evaluate("document.querySelector('.hl-brief-result [data-reference]').getBoundingClientRect().top>=document.querySelector('.hl-brief').getBoundingClientRect().top"),
      'the reference result remains in view when the form is expanded');
    await screenshot('style-reference');
    await fx.resize(360,740);
    await fx.evaluate("document.querySelector('[name=referenceRef]').scrollIntoView({block:'center'})");
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief,.hl-brief-result,[data-group=briefAdvanced]')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'style options and proof fit a narrow screen');
    await screenshot('style-reference-mobile');
    await fx.resize(1280,900);
    await type(fields+'referenceRef]','');
    await type(fields+'forwardMaxFraction]',-70);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && !document.querySelector('.hl-halt') && document.querySelector('[data-group=briefAdvanced] summary')?.textContent.includes('已限制前进占比')",
      'the live service accepts an explicit mostly-backwards upper limit without a JSON editor');
    await type(fields+'forwardMaxFraction]','');
    await type(fields+'constraints]','{"biomechanics":{"limits":[{"metric":"leftKneeFlexion","kind":"hard","maxDegrees":-1}]}}');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-halt') && document.querySelector('.hl-brief-result')?.textContent.includes('测量定义') && !document.querySelector('[data-draft=brief]')",
      'an impossible hard angle range is explained before an execution draft');
    await type(fields+'constraints]','');
    await click('[data-group=briefAdvanced] summary');
    for (const [activity,values] of [
      ['stop',{startSpeedMin:1,endSpeedMax:.5,brakingMinFraction:70}],
      ['jump',{apexMinMetres:.2}],['turn',{absTurnMinDegrees:60}],['slide',{sidewaysMinFraction:75}]
    ]) {
      await type(fields+'activity]',activity);
      if (activity==='stop') await click('[data-group=cueLimits] summary');
      for (const [key,value] of Object.entries(values)) await type(fields+key+']',value);
      await click('.hl-brief .primary');
      await expect("!!document.querySelector('[data-draft=brief]') && !document.querySelector('.hl-halt') && document.querySelectorAll('[data-group=cueLimits] input:enabled').length==="+Object.keys(values).length,
        activity+' accepts human-readable movement requirements with no JSON');
      if (activity==='stop') await screenshot('stop-requirements');
    }
    await type(fields+'activity]','general');
    ok(await fx.evaluate("document.querySelector('[data-group=cueLimits]').hidden && !document.querySelector('[data-group=cueLimits] input:enabled') && !document.querySelector('.hl-estimate')"),
      'inactive requirements are withdrawn when the movement type changes');
    await click('[data-group=routeTitle] summary');
    await type(fields+'routeMode]','guide');
    await type(fields+'toX]',1);
    await type(fields+'toZ]',2.5);
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief-result')?.textContent.includes('实际轨迹不参与验收') && !!document.querySelector('[data-draft=brief]')",
      'a guidance-only path does not claim measured route acceptance');
    await type(fields+'routeMode]','keys');
    await type(fields+'toleranceCm]',5);
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief-result')?.textContent.includes('2 个关键点') && !!document.querySelector('[data-draft=brief]')",
      'a key-only request checks the specified endpoints');
    await type(fields+'routeMode]','linear');
    await type(fields+'viaX]',1);
    await type(fields+'viaZ]',.5);
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief-result')?.textContent.includes('3 个关键点，允许偏差 5 厘米') && !!document.querySelector('[data-draft=brief]')",
      'a typed bend plans a linear per-frame check with an explicit tolerance');
    await fx.evaluate("document.querySelector('[data-group=routeTitle]').scrollIntoView({block:'center'})");
    await screenshot('route');
    await fx.resize(360,740);
    await fx.evaluate("document.querySelector('[data-group=routeTitle]').scrollIntoView({block:'center'})");
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-route-plot,[data-group=routeTitle] .hl-field')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the route and its controls fit a narrow mobile dialog');
    await screenshot('route-mobile');
    await fx.resize(1280,900);
    await click('[data-group=briefAdvanced] summary');
    await type(fields+'constraints]','{"criteria":{"speedMax":0.1}}');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-halt') && document.querySelector('.hl-brief-result')?.textContent.includes('冲突') && !document.querySelector('[data-draft=brief]')",
      'an incompatible speed cap blocks the trip before a draft can be created');
    await type(fields+'constraints]','{"limits":{"maxRootStepMetres":0.01}}');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-halt') && document.querySelector('.hl-brief-result')?.textContent.includes('每帧步长上限') && !document.querySelector('[data-draft=brief]')",
      'a path requiring an impossible per-frame step exposes the actionable route conflict');
    await type(fields+'routeMode]','off');
    await click('[data-group=routeTitle] summary');
    await type(fields+'constraints]','{"criteria":{"trajectoryXZ":{"points":[{"frame":59,"x":1,"z":2}],"mode":"keys","toleranceMetres":0.05}}}');
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief-result')?.textContent.includes('1 个关键点') && !!document.querySelector('[data-draft=brief]')",
      'one formal measured point works independently of the simple endpoint editor');
    await type(fields+'constraints]','');
    await click('[name=reuse]');
    for (const purpose of ['reach','sit','stairs','passage','carry','slide']) {
      await type(fields+'purpose]',purpose);
      await click('[data-group=briefAdvanced] button');
      await click('.hl-brief .primary');
      await expect("!!document.querySelector('[data-draft=brief]') && !!document.querySelector('.hl-estimate') && !document.querySelector('.hl-halt')",
        purpose+' constraint example passes a live plan check with no execution');
      await click('[data-group=briefAdvanced] button:nth-of-type(2)');
    }
    await click('[name=lockFeet]');
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-brief-result')?.textContent.includes('锁脚') && !document.querySelector('[data-draft=brief]')",
      'intentional sliding with foot locking is blocked before it can result in an action');
    await click('[name=lockFeet]');
    await type(fields+'purpose]','general');
    await click('[data-group=briefAdvanced] summary');
    await click('[data-group=briefBudget] summary');
    await type(fields+'frameSteps]',1440);
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-estimate')?.textContent.includes('剩余预算支持 1 条') && !!document.querySelector('[data-draft=brief]')",
      'a 1440-frame-step cap reduces the generation estimate from two takes to one');
    await type(fields+'frameSteps]',0);
    await type(fields+'query]','does-not-exist');
    await click('.hl-brief .primary');
    await expect("document.querySelector('.hl-halt') && !document.querySelector('[data-draft=brief]') && document.querySelector('.hl-estimate')?.textContent.includes('0 帧步')",
      'a zero compute budget with no matching clip cannot result in a generation draft');
    await type(fields+'query]','Studio Walk');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('[data-match]').length===1 && !!document.querySelector('[data-draft=brief]')",
      'zero generation budget still permits planning a CPU check on a tagged, matching motion');
    const lookupId=()=>fx.evaluate("document.querySelector('[data-group=briefId] input')?.value");
    const singleId=await lookupId();
    await click('.hl-brief form [data-group=soleTitle] summary');
    await type('.hl-brief form [name=soleMm]',0);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-brief-result .hl-halt') && document.querySelector('.hl-brief-result').innerText.includes('地面') && !document.querySelector('[data-draft=brief]')",
      'a six-point threshold without a known ground plane blocks stock work');
    await type('.hl-brief form [name=groundMetres]',0);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('[data-match]').length===1",
      'explicit zero depth on a verified skeleton is a valid preflight');
    const footId=await lookupId();
    ok(footId!==singleId,'explicit zero depth creates a distinct brief');
    await type('.hl-brief form [name=soleMm]','');
    await type('.hl-brief form [name=groundMetres]','');
    await click('.hl-brief .primary');
    await expect("document.querySelector('[data-group=briefId] input')?.value==="+JSON.stringify(singleId),
      'clearing optional foot settings recovers the exact original receipt');
    await click('[data-mode=lookup]');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('[data-match]').length===1 && !document.querySelector('[data-copy=brief]')",
      'a single preflight can be reopened by ID without copying an invented input summary');
    ok(await lookupId()===singleId,'the original single ID is retained during lookup');
    await fx.resize(390,866);
    await click('[data-mode=set]');
    ok(await fx.evaluate("(()=>{const view=document.querySelector('.hl-brief'),box=view.getBoundingClientRect(),submit=view.querySelector('.primary'),b=submit.getBoundingClientRect();return !view.scrollTop && b.top>=box.top && b.bottom<=box.bottom && submit.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-2))})()"),
      'the default set exposes its full preflight button above the footer on a 390 by 866 mobile screen');
    await fx.resize(1280,900);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('.hl-set-item').length===5 && document.querySelector('.hl-brief-result').innerText.includes('建议逐项核验')",
      'the full game preset finds compatible stock and starts with a trial proposal');
    const setId=await lookupId();
    const lookup=async id=>(await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action:'brief',brief:{id}})).json;
    const proposed=await lookup(setId);
    ok(setId!==singleId && proposed.executed===false && proposed.budget.limits.frameSteps===7560 &&
      proposed.budget.limits.generations===1 && proposed.budget.limits.auditions===10 &&
      proposed.items.map(i=>i.frames).join()==='60,60,60,75,60' && proposed.items.every(i=>i.status==='pending') &&
      proposed.next?.tool==='motion_audition' && proposed.coverage.considered>0 && Object.values(proposed.budget.used).every(n=>n===0),
      'the session-bound set consists of five independent durations, with no debit or implicit use of the single budget');
    await fx.evaluate("document.querySelector('.hl-brief').scrollTop=0");
    await screenshot('set');
    await click('[data-mode=lookup]');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('.hl-set-item').length===5 && !!document.querySelector('[data-draft=brief]')",
      'the real set receipt is readable from the same project and thread');
    ok(await lookupId()===setId,'the set lookup keeps its original ID');
    await click('[data-mode=set]');
    await type('.hl-brief [name=effort]','stock');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('.hl-set-item').length===5 && !!document.querySelector('[data-draft=brief]')",
      'matching stock permits an explicit trial proposal even with no model budget');
    const onlyStock=await lookup(await lookupId());
    ok(onlyStock.briefId!==setId && onlyStock.budget.limits.frameSteps===0 && onlyStock.budget.limits.candidates===0 &&
      onlyStock.budget.limits.generations===0 && onlyStock.budget.limits.auditions===5 && onlyStock.stage==='audition',
      'stock-only has zero generation credit and one trial per requested action');
    for (const key of ['idle','walk','run','stop','turn']) await type('.hl-brief [name='+key+'Seconds]',9.5);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('.hl-halt') && !document.querySelector('[data-group=briefId], [data-draft=brief]') && document.querySelector('.hl-estimate')?.innerText.includes('34200')",
      'a stopped stock-only plan distinguishes the theoretical gap from an authorized proposal');
    await fx.resize(360,740);
    await type('.hl-brief [name=effort]','reuse');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelector('.hl-estimate')?.innerText.includes('34200')",
      'one balanced new batch is proposed only after switching to reuse-first');
    const emptyStock=await lookup(await lookupId());
    ok(emptyStock.stage==='generate' && emptyStock.next?.tool==='kimodo_generate' && emptyStock.next.independent===5 &&
      emptyStock.estimate.frames===1425 && emptyStock.estimate.frameSteps===34200 && Object.values(emptyStock.budget.used).every(n=>n===0),
      'a gap quote uses the sum of the missing frames without multiplying by the sample count again');
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-brief,.hl-brief-modes,.hl-brief-result,.hl-set-grid,.hl-set-row,.hl-set-item')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the live Chinese stock and set results fit a narrow screen');
    await screenshot('set-gap-mobile');
    await fx.resize(390,866);
    await click('[data-mode=sequence]');
    ok(await fx.evaluate("(()=>{const view=document.querySelector('.hl-brief'),box=view.getBoundingClientRect(),submit=view.querySelector('.primary'),b=submit.getBoundingClientRect();return !view.scrollTop && b.top>=box.top && b.bottom<=box.bottom && submit.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-2)) && view.innerText.includes('315 帧') && view.innerText.includes('7560')})()"),
      'continuous game phases expose the total and an unobstructed preflight button on mobile');
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('.hl-brief-result .hl-phase-list li').length===5 && document.querySelector('.hl-estimate').innerText.includes('完整审片需 2 次')",
      'a game sequence shows one quote with a multi-preview coverage warning');
    const continuousId=await lookupId();
    const game=await lookup(continuousId);
    ok(continuousId!==setId && game.stage==='generate' && game.executed===false && game.sequence.frames===315 &&
      game.sequence.transition===5 && game.sequence.phases.every(p=>p.reviewRequired) &&
      game.sequence.phases.map(p=>p.startFrame+'-'+p.endFrame).join()==='0-60,60-120,120-180,180-255,255-315' &&
      game.estimate.frameSteps===7560 && game.estimate.candidates===1 && game.next.tool==='kimodo_generate' &&
      Object.values(game.budget.used).every(n=>n===0),
      'the auth-bound continuous quote preserves five absolute contiguous windows and does not charge generation');
    await fx.evaluate("document.querySelector('.hl-brief').scrollTop=0");
    await screenshot('sequence-mobile');
    await fx.resize(1280,900);
    await type('.hl-sequence [name=preset]','free');
    await type('.hl-sequence [name=effort]','stock');
    await type('.hl-sequence [data-phase="1"] [name=gesture]','left:wave');
    await type('.hl-sequence [data-phase="2"] [name=gesture]','look-up');
    await click('.hl-sequence [data-phase="2"] [data-edit=phase]');
    await type('.hl-sequence [data-phase="2"] [name=stepsMin]',0);
    await type('.hl-sequence [data-phase="2"] textarea','{"limits":{"maxRootStepMetres":0.001},"criteria":{"trajectoryXZ":{"mode":"keys","points":[{"frame":30,"x":0,"z":0},{"frame":59,"x":0,"z":2}],"toleranceMetres":0.01}}}');
    await click('.hl-sequence [data-phase="2"] [data-edit=phase]');
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-fix-phase]') && !document.querySelector('[data-draft=brief],[data-open-phase]')",
      'the contradictory path budget is diagnosed before a stock trial or handoff');
    await click('[data-fix-phase="2"]');
    ok(await fx.evaluate("document.activeElement.matches('[data-phase=\"2\"] textarea')"),
      'the correction button focuses the second phase without changing any constraints');
    await type('.hl-sequence [data-phase="2"] textarea','{"criteria":{"trajectoryXZ":{"mode":"keys","points":[{"frame":30,"x":0,"z":0}],"toleranceMetres":0.8}}}');
    await click('.hl-sequence [data-group=seqOptions] summary');
    await type('.hl-sequence [name=query]','Studio Walk');
    await type('.hl-sequence [name=groundMetres]',0);
    await type('.hl-sequence [name=wholeJson]','{"space":[{"joint":"body","mode":"inside","boxMin":[-4,-1,-4],"boxMax":[4,4,4],"radiusMetres":0.06,"startFrame":22,"endFrame":36}]}');
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('[data-open-phase]').length===2 && document.querySelector('[name=stockClip]').options.length===1",
      'a tagged 60-frame take is offered for both repeated phases with a left-hand request and a head-only cue');
    const sequenceId=await lookupId();
    const phases=await lookup(sequenceId);
    ok(phases.stage==='audition' && phases.executed===false && phases.next.tool==='motion_audition' &&
      phases.sequence.phases[0].gesture==='wave' && phases.sequence.phases[0].hand==='left' &&
      phases.sequence.phases[1].gesture==='look-up' && !('hand' in phases.sequence.phases[1]) &&
      phases.matches[0].sha256===hash && phases.matches[0].candidate===2 && phases.matches[0].verified===false &&
      Object.entries(phases.budget.limits).every(([k,v])=>k==='auditions'?v===3:v===0) &&
      Object.values(phases.budget.used).every(n=>n===0),
      'stock-only phase planning neither consumes credits nor certifies or changes the source');
    await screenshot('sequence-stock');
    await type('.hl-sequence [data-group=seqOptions] [name=soleMm]',10);
    await type('.hl-sequence [data-phase="2"] [name=soleMm]',0);
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('[data-open-phase]').length===2",
      'an independent whole-foot limit and a stricter phase limit coexist');
    const bounded=await lookup(await lookupId());
    ok(bounded.briefId!==sequenceId && bounded.executed===false && bounded.stage==='audition' &&
      bounded.budget.limits.frameSteps===0 && Object.values(bounded.budget.used).every(n=>n===0),
      'full and local six-point criteria change the receipt but spend no budget');
    await type('.hl-sequence [data-phase="2"] [name=soleMm]','');
    await type('.hl-sequence [data-group=seqOptions] [name=soleMm]','');
    await click('.hl-sequence .primary');
    await expect("document.querySelector('[data-group=briefId] input')?.value==="+JSON.stringify(sequenceId),
      'removing six-point checks leaves trajectory, step and gesture requirements intact');
    await click('[data-mode=lookup]');
    await click('.hl-brief .primary');
    await expect("document.querySelectorAll('[data-open-phase]').length===2 && !document.querySelector('[data-copy=brief]')",
      'the read-only sequence receipt opens from the shared lookup');
    ok(await lookupId()===sequenceId,'lookup preserves the authorized sequence ID');
    await click('[data-open-phase="2"]');
    await expect("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && [...document.querySelectorAll('[data-group=interval][open] input[type=number]')].slice(0,2).map(n=>n.value).join()==='30,59'",
      'phase 2 opens the matched candidate and selects only its last 30 source frames');
    await expect("document.querySelector('.hl-player video')?.readyState>=2 && document.querySelector('[data-group=interval][open] input')?.value==='30'",
      'the selected interval survives loading and positioning its bound review');
    await click('[data-go=timing]');
    await expect("document.activeElement?.dataset.time==='mode' && document.querySelector('[data-time=mode]').value==='off' && document.querySelector('[data-time=first]').value==='30' && document.querySelector('[data-time=last]').value==='59' && !document.querySelector('[data-draft=brief]')",
      'a source interval opens local edits without enabling a method or reusing an old draft');
    await type('[data-time=mode]','keys');
    await type('[data-time=seqGround]',0);
    await type('[data-time=mapOut]',40);
    await type('[data-time=mapOrigin]',53);
    await click('.hl-brief .primary');
    ok(await fx.evaluate("!document.querySelector('.hl-estimate,[data-draft=brief]') && document.querySelector('.hl-brief [role=alert]').innerText.includes('速率')"),
      'a timing curve that would exceed twice the source rate cannot reach a preflight');
    await type('[data-time=mapOrigin]',40.5);
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-time=request]') && !!document.querySelector('[data-draft=brief]') && document.querySelector('[data-time=request]').innerText.includes('30–59')",
      'a half-frame edit reaches an authenticated preflight on the selected interval');
    const timeId=await lookupId();
    const timing=await lookup(timeId);
    ok(timing.executed===false && timing.stage==='repair' && timing.reasons.includes('local_edit') &&
      timing.estimate.frameSteps===0 && timing.estimate.frames===60 && timing.matches[0]?.sha256===hash &&
      timing.next.tool==='motion_compose' && timing.next.arguments.timeMap.keys[0].sourceFrame===40.5 &&
      Object.entries(timing.budget.limits).every(([k,v])=>v===(['repairs','auditions'].includes(k)?1:0)) &&
      Object.values(timing.budget.used).every(v=>v===0),'timing reserves one repair and one check without issuing either call');
    await fx.evaluate("document.querySelector('[data-group=localTiming]').scrollIntoView({block:'center'})");
    await screenshot('timing-keys');
    await fx.resize(360,760);
    await fx.evaluate("document.querySelector('[data-group=localTiming]').scrollIntoView({block:'center'})");
    ok(await fx.evaluate("[...document.querySelectorAll('.hl-map-keys li,[data-group=localTiming],.hl-route-plot,.hl-brief-result')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'a timing key and its shift graph fit a 360px viewport');
    await screenshot('timing-keys-mobile');
    await fx.resize(1280,900);
    await type('[data-time=mode]','off');
    await click('[name=reuse]');
    await click('[data-mode=sequence]');
    ok(await fx.evaluate("document.querySelector('[name=preset]').value==='free' && document.querySelector('[data-phase=\"1\"] [name=gesture]').value==='left:wave' && !document.querySelector('[data-draft=brief]')"),
      'returning to a sequence restores independent user edits without reusing a prior authorization');
    await type('.hl-sequence [name=whole]',phases.matches[0].ref);
    await type('.hl-sequence [data-phase="1"] [name=activity]','stop');
    await click('[data-group=localTiming] summary');
    await type('[data-time=mode]','suggest');
    await type('[data-time=mapMaxOffset]',.35);
    await click('.hl-sequence .primary');
    await expect("!!document.querySelector('[data-time=request]') && !!document.querySelector('[data-draft=brief]') && document.querySelector('[data-time=seqGround]').readOnly",
      'a stop suggestion inherits the same known ground as the full sequence');
    const advice=await lookup(await lookupId());
    ok(advice.stage==='audition' && advice.executed===false && advice.matches[0].sha256===hash &&
      advice.next.tool==='motion_audition' && advice.sequence.phases[0].activity==='stop' &&
      advice.sequence.phases[0].hand==='left' && advice.sequence.phases[1].gesture==='look-up' &&
      Object.entries(advice.budget.limits).every(([k,v])=>v===(k==='auditions'?1:0)) &&
      Object.values(advice.budget.used).every(v=>v===0),'a stop estimate retains the handed gesture and costs no generation or repair');
    await type('[data-time=mode]','off');
    await fx.resize(1280,900);
    await click('[data-mode=single]');
    ok(await fx.evaluate("document.querySelector('[name=query]').value==='Studio Walk' && document.querySelector('[name=frameSteps]').value==='0' && !document.querySelector('.hl-set-item, [data-draft=brief]')"),
      'switching back to a single move restores its query and zero generation cap');
    await click('.hl-brief .primary');
    await expect("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('[data-match]').length===1",
      'returning to single preflight requires an explicit read before drafting');
    await fx.evaluate("document.querySelector('#promptInput').value='保留已有输入'");
    await click('[data-draft=brief]');
    const draft=await fx.evaluate("document.querySelector('#promptInput').value");
    const id=/brief\.id=([a-f0-9]{64})/.exec(draft)?.[1];
    if (!id) throw Error('Missing exact controlled workflow identity');
    ok(draft.startsWith('保留已有输入\n') && !draft.includes('Studio Walk') && !draft.includes('rootPath') && !draft.includes('jobs/'),
      'review draft preserves text and omits conditions, query and source paths');
    const resumed=(await fx.request('POST','/api/hyperlink/project',{sessionId:fx.sid,action:'brief',brief:{id}})).json;
    ok(resumed.ok===true && resumed.executed===false && resumed.stage==='audition' && resumed.briefId===id &&
      resumed.matches.length===1 && resumed.estimate.frameSteps===0 && Object.values(resumed.budget.used).every(n=>n===0),
      'the draft ID retrieves the same unspent read-only proposal from this isolated thread');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch (e) {
    if (fx?.evaluate) {
      const alert=await fx.evaluate("document.querySelector('.hl-dialog [role=alert]:not([hidden])')?.textContent").catch(()=>null);
      if (alert) console.error('Panel warning',alert);
      const status=await fx.evaluate("document.querySelector('[data-group=selectVersion][open]')?.innerText").catch(()=>null);
      if (status) console.error('Selection state',status);
      const plan=await fx.evaluate("document.querySelector('.hl-proposals')?.innerText?.slice(0,400)").catch(()=>null);
      if (plan) console.error('Proposal state',plan);
      const preflight=await fx.evaluate("document.querySelector('.hl-brief-result')?.innerText?.slice(0,400)").catch(()=>null);
      if (preflight) console.error('Preflight state',preflight);
    }
    suite.fail(e.message);
  } finally {
    if (fx) await fx.close();
  }
  suite.done({exit:true});
})();
