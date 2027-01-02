'use strict';
// The 3D player of HyperLink where things do not line up: clips that follow each other on a timeline, a part of one frame, a
// thinned viewer file, views that close while their file is on its way, files that cannot be read, and a browser without WebGL.
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { viewFile, motionFile } = require('./lib/motion-stage-fixture');
const { sampleWork, sampleScene, installPage, sha, id } = require('./lib/hyperlink-page-fixture');
const suite = createRunner('HYPERLINK PLAYBACK BROWSER');
const { ok } = suite;

(async () => {
  const sentence = 'The left shin is 0.06 m inside the right shin (frames 22 to 26, most at 24). Place the feet farther apart.';
  const work = await sampleWork({ marks: [{ frame: 24, endFrame: 26, kind: 'warning', label: sentence }] }), { library, voices, motionRun } = work;
  // A long take is thinned for the page: every second frame of 60. Its performer has a name of its own.
  const third = await motionFile({ frames: 60, x: 2 }), thin = Object.assign(await viewFile({ frames: 30, fps: 15, x: 2, sha256: sha(third) }), { step: 2, sourceFrames: 60 });
  library.push(work.clip(3, third, { view: { ref: `rlink:${id('thin')}:1`, frames: 30, fps: 15, ...work.put(Buffer.from(JSON.stringify(thin)), 'application/json') } }));
  const scene = await sampleScene(work);
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-hl-playback-', config: { newLook: false, stewardEnabledV1: false, uiMode: 'pro', locale: 'zh-CN' },
      browserArgs: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
      prepare: async f => { f.sid = (await f.request('POST', '/api/sessions', { cwd: f.work, title: 'HyperLink' })).json.session.id; } });
    const { evaluate } = fx, wait = (expression, tries = 400) => fx.waitForEval(expression, tries), q = JSON.stringify, sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const click = selector => evaluate(`(()=>{const n=document.querySelector(${q(selector)});if(!n)throw Error('missing '+${q(selector)});n.click()})()`);
    const press = (words, within = '.hl-dialog') => evaluate(`(()=>{const n=[...document.querySelectorAll(${q(within)}+' button')].find(b=>b.textContent.trim()===${q(words)}&&b.getClientRects().length);if(!n)throw Error('no button '+${q(words)});n.click()})()`);
    const shot = async name => { const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE; if (dir && path.isAbsolute(dir)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot()); } };
    const clean = () => fx.exceptions.length === 0;
    if (!await wait(`state?.currentSession?.id===${q(fx.sid)}`)) throw Error('thread did not open');
    await installPage(evaluate, work);
    if (!await evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await wait("!!document.querySelector('#hyperlinkProjectBtn')?.getClientRects().length");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===3 && !!document.querySelector('.hl-look .ms')"), 'the panel is open on the first take');

    // ---- what the engine wrote, in short and in the language of the page ----------------------------------------------------------
    await click('.ms-play');
    ok(await wait("[...document.querySelectorAll('.ms-chip')].some(c=>c.textContent.includes('左小腿穿进右小腿'))"), 'the place says what and where in Chinese');
    ok(await evaluate("[...document.querySelectorAll('.ms-chip')].every(c=>!/inside|frames/.test(c.textContent))"), 'and the English sentence is not in the row');
    await evaluate("[...document.querySelectorAll('.ms-chip')].find(c=>c.textContent.includes('左小腿')).click()");
    ok(await evaluate(`document.querySelector('.ms-said').textContent===${q(sentence)} && !document.querySelector('.ms-said').hidden && document.querySelector('.ms-slider').value==='24'`), 'opening the place shows the whole sentence');
    await evaluate("document.querySelector('.ms-view canvas').focus()");
    await fx.key('ArrowRight', { keyCode: 39 });
    ok(await wait("document.querySelector('.ms-said').hidden"), 'and moving on puts it away');

    // ---- one frame, two frames, and a file that holds every second frame ------------------------------------------------------------
    const fields = "[...document.querySelectorAll('[data-group=interval] input[type=number]')].slice(0,2).map(n=>n.value).join()";
    const range = async (first, last) => {
      await evaluate("document.querySelector('[data-group=interval]').open=true");
      await evaluate(`(()=>{const [a,b]=document.querySelectorAll('[data-group=interval] input[type=number]');a.value=${first};b.value=${last};a.dispatchEvent(new Event('input',{bubbles:true}));b.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      await press('看起点', '[data-group=interval]');
      await sleep(120);
    };
    await range(37, 37);
    ok(await evaluate(fields) === '37,37' && await evaluate("document.querySelector('.ms-slider').value") === '37', 'choosing one frame moves the player and keeps the choice: ' + await evaluate(fields));
    ok(await evaluate("document.querySelector('.hl-pickbar strong')?.textContent.includes('37')"), 'the bar under the player names the same frame');
    await range(10, 11);
    ok(await evaluate(fields) === '10,11', 'two frames stay two frames');
    await evaluate("document.querySelector('.hl-pickbar [data-draft=edit]').click()");
    ok(await wait("!document.querySelector('.hl-dialog')") && await evaluate("/第 10 帧到第 12 帧之前/.test(document.querySelector('#promptInput').value)"), 'the wish names exactly these frames');
    await click('#hyperlinkProjectBtn');
    await wait("document.querySelectorAll('.hl-entry').length===3 && !!document.querySelector('.hl-look .ms')");
    await click('.hl-entry:nth-child(3)');
    ok(await wait("document.querySelector('.hl-look .ms-clock')?.textContent.includes('/ 58')"), 'a thinned file counts in frames of the take');
    await click('.ms-play');
    for (const [a, b] of [[11, 20], [10, 11], [59, 59], [58, 59]]) { await range(a, b); ok(await evaluate(fields) === a + ',' + b, `${a}-${b} on a thinned file is kept as it was typed: ` + await evaluate(fields)); }
    await press('取消选择', '.hl-pickbar');
    ok(await evaluate(fields) === '0,59', 'clearing the choice means the whole take');

    // ---- a view that closes while its file is still on the way ------------------------------------------------------------------------
    await click('[data-section=history]');
    await evaluate("(async()=>{const {remember}=await import('/js/hyperlink-look.js');for(let i=0;i<6;i++) await remember('x'+i,async()=>i)})()");
    await click('[data-section=library]');
    await wait("!!document.querySelector('.hl-look .ms') && document.querySelectorAll('.hl-entry').length===3");
    await click('.hl-entry:nth-child(1)');
    await wait("document.querySelector('.hl-entry:nth-child(1)').getAttribute('aria-pressed')==='true' && !!document.querySelector('.hl-look .ms')");
    await click('.hl-pinning button');
    await wait("!!document.querySelector('.hl-pinning button')");
    await evaluate("(async()=>{const {remember}=await import('/js/hyperlink-look.js');for(let i=0;i<6;i++) await remember('y'+i,async()=>i);hl.slow=900})()");
    await click('.hl-entry:nth-child(2)');
    await wait("document.querySelector('.hl-entry:nth-child(2)').getAttribute('aria-pressed')==='true' && !!document.querySelector('.hl-pinning .primary')");
    ok(await evaluate("!document.querySelector('.hl-look .ms')"), 'the second take is still on its way');
    await click('.hl-pinning .primary');
    ok(await wait("!!document.querySelector('.ms-split')") && await evaluate("!document.querySelector('.hl-look-status').textContent"), 'comparing at that moment shows both takes and no error');
    await evaluate('hl.slow=0');

    // ---- side by side: names and poses each have their place ---------------------------------------------------------------------------
    await evaluate("(()=>{const s=document.querySelector('.ms-slider');s.value=30;s.dispatchEvent(new Event('input',{bubbles:true}))})()");
    ok(await wait("[...document.querySelectorAll('.ms-caption')].some(c=>!c.hidden) && document.querySelectorAll('.ms-take:not([hidden])').length===2"), 'both names and the pose of the first take are shown');
    ok(await evaluate("(()=>{const box=n=>n.getBoundingClientRect(),c=[...document.querySelectorAll('.ms-caption')].filter(n=>!n.hidden).map(box),t=[...document.querySelectorAll('.ms-take')].filter(n=>!n.hidden).map(box),v=box(document.querySelector('.ms-view'));return c.every(a=>t.every(b=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top)) && c[0].right<=v.left+v.width/2+1})()"),
      'the pose covers no name and stays in its own half');
    await shot('playback-side');
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(400);
    ok(await evaluate("['A','B'].every(r=>{const n=document.querySelector('.hl-entry[data-role='+r+'] strong');return n && n.textContent.includes('候选') && n.scrollWidth<=n.clientWidth+1})"), 'in a narrow window the names of both takes stay readable');
    await shot('playback-900');
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);

    // ---- clips that follow each other ---------------------------------------------------------------------------------------------------
    const layer = (row, index, atMs, endMs, more) => ({ index, lane: 'body', ref: row.ref, sha256: row.sha256, type: row.type, atMs, inMs: 0, outMs: endMs - atMs, endMs, fps: 30, ...more });
    const voice = (row, index, atMs, endMs) => ({ index, lane: 'voice', ref: row.ref, sha256: row.sha256, type: row.type, kind: 'audio', atMs, inMs: 0, outMs: endMs - atMs, endMs });
    const [one, two] = library, clock = "Number(/([\\d.]+) s$/.exec(document.querySelector('.hl-watch .ms-clock')?.textContent||'')?.[1]??-1)";
    await evaluate(`(async()=>{await fetch('/api/hyperlink/project',{method:'POST',body:JSON.stringify({action:'select',track:'main',ref:${q(one.ref)},run:${q(motionRun)},digest:${q(one.digest)}})})})()`);
    const watch = async timeline => { await evaluate(`hl.timeline=${q(timeline)}`); await click('[data-section=library]'); await wait("!!document.querySelector('.hl-entry')"); await click('[data-section=timeline]'); await wait("!!document.querySelector('[data-go=watch]')"); await click('[data-go=watch]'); };
    const goTo = async frame => { await evaluate(`(()=>{const s=document.querySelector('.hl-watch .ms-slider');s.value=${frame};s.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(150); };

    await watch({ durationMs: 3000, tracks: [layer(one, 0, 0, 1200), layer(two, 1, 1500, 3000)] });
    ok(await wait(`${clock}>1.6`), 'the player goes on from one clip to the next');
    ok(clean(), 'nothing breaks in the gap between them ' + JSON.stringify(fx.exceptions).slice(0, 200));
    await click('.hl-watch .ms-play');
    ok(await evaluate("document.querySelectorAll('.hl-watch .ms-tag:not([hidden])').length===0"), 'one performer after the other needs no numbers');
    await goTo(40);
    const { decodePng } = require('./lib/png-grid');
    const light = async () => { const box = await evaluate("(()=>{const r=document.querySelector('.hl-watch .ms-view').getBoundingClientRect();return {x:r.x+r.width*.2,y:r.y+r.height*.15,width:r.width*.5,height:r.height*.6}})()"); const { pixels } = decodePng(await fx.screenshot(box)); let bright = 0, sum = 0; for (let i = 0; i < pixels.length; i += 4) { const v = pixels[i] + pixels[i + 1] + pixels[i + 2]; sum += v; if (v > 420) bright++; } return { bright, mean: sum / pixels.length * 4 / 3 }; };
    const gap = await light();
    await goTo(20);
    const there = await light();
    ok(there.bright > 200 && gap.bright < there.bright / 4, 'between two clips the ground is empty: figure and props belong to their clip ' + JSON.stringify([gap, there]));
    ok(Math.abs(gap.mean - there.mean) < 40, 'and the ground does not turn dark');

    // A voice longer than the clip, and a clip that starts late.
    await evaluate("(()=>{window.sounds=[];const A=window.Audio;window.Audio=function(url){const a=new A(url);sounds.push(a);return a}})()");
    await watch({ durationMs: 2400, tracks: [layer(one, 0, 700, 1400), voice(voices[0], 1, 900, 2400)] });
    ok(await wait(`${clock}>1.7`), 'picture and voice go on after the clip has ended, and before it begins');
    ok(await wait(`!sounds[0].paused && Math.abs(${clock}-.9-sounds[0].currentTime)<.3`), 'and they stay together');
    ok(clean(), 'no error in the frame loop ' + JSON.stringify(fx.exceptions).slice(0, 200));

    // Two at the same time are two people.
    await watch({ durationMs: 2001, tracks: [layer(one, 0, 0, 2001), layer(library[2], 1, 0, 2001)] });
    ok(await wait("[...document.querySelectorAll('.hl-watch .ms-tag:not([hidden])')].length===2"), 'two performers at the same time carry their names');

    ok(await evaluate("document.querySelector('.hl-watch .ms-slider').max") === '59', 'the timeline ends with the last frame of its clips');

    // ---- a scene: one job, one picture, everybody a take of their own ------------------------------------------------------------------
    await evaluate(`hl.library.push(...${q(scene)})`);
    await watch({ durationMs: 2000, tracks: scene.map((row, i) => layer(row, i, 0, 2000, { lane: 'body' + i })) });
    ok(await wait("[...document.querySelectorAll('.hl-watch .ms-tag:not([hidden])')].map(n=>n.textContent).sort().join()==='driver,guest'"), 'two performers of a scene on two layers are two people, not four');
    await click('[data-section=library]');
    await wait("document.querySelectorAll('.hl-entry').length===5");
    await click('.hl-entry:nth-child(5)');
    ok(await wait("document.querySelector('.hl-pane h4')?.textContent.includes('guest') && [...document.querySelectorAll('.hl-look .ms-tag:not([hidden])')].length===2"), 'the second performer opens on the picture of the whole scene');
    ok(await evaluate(`!hl.reads.some(r=>r==='master '+${q(scene[1].ref)})`), 'without reading the motion file for it');

    // ---- a job that keeps the graphics card ----------------------------------------------------------------------------------------------
    await click('[data-section=history]');
    await wait("document.querySelectorAll('.hl-entry').length===4");
    ok(await evaluate("!document.querySelector('[data-go=release]')"), 'other jobs have nothing to release');
    await click('.hl-entry:nth-child(2)');
    ok(await wait("!!document.querySelector('[data-go=release]')"), 'a job that holds the card says so');
    await click('[data-go=release]');
    ok(await wait(`hl.calls.some(c=>c.action==='release' && c.run===${q(id('working'))}) && !document.querySelector('[data-go=release]')`), 'and one press gives it back');
    await click('[data-section=timeline]');
    await wait("!!document.querySelector('[data-go=watch]')");

    // ---- the player ends with the version it shows ------------------------------------------------------------------------------------------
    const alive = "hl.contexts.filter(c=>!c.isContextLost()).length";
    for (let i = 0; i < 5; i++) {
      await evaluate("document.querySelector('.hl-revision').requestSubmit()");
      await wait("!!document.querySelector('[data-go=watch]')");
      await click('[data-go=watch]');
      await wait("!!document.querySelector('.hl-watch .ms')");
    }
    const contexts = await evaluate(alive);
    ok(contexts <= 2, 'watching version after version leaves no player behind: ' + contexts);

    // ---- a file that cannot be read for a moment ----------------------------------------------------------------------------------------------
    await evaluate("(async()=>{const {remember}=await import('/js/hyperlink-look.js');for(let i=0;i<6;i++) await remember('z'+i,async()=>i);hl.broken=true})()");
    await watch({ durationMs: 2000, tracks: [layer(one, 0, 0, 2000)] });
    ok(await wait("document.querySelector('.hl-watch')?.textContent.includes('暂时读不出来') && !!document.querySelector('.hl-watch button')"), 'a file that cannot be read is said, with a way to try again');
    await evaluate('hl.broken=false');
    await click('.hl-watch button');
    ok(await wait("!!document.querySelector('.hl-watch .ms')"), 'and trying again plays the timeline');

    // ---- more than can be played ----------------------------------------------------------------------------------------------------------------
    await watch({ durationMs: 7000, tracks: Array.from({ length: 34 }, (_, i) => layer(i % 2 ? two : one, i, i * 200, i * 200 + 200)) });
    ok(await wait("/32.*34/.test(document.querySelector('.hl-watch .hl-look-status')?.textContent||'')"), 'what is left out is said');
    await goTo(150);
    ok(clean(), 'many clips play without an error');

    // ---- the conversation ------------------------------------------------------------------------------------------------------------------------
    await evaluate("document.querySelector('.hl-dialog .modal-head button').click()");
    await evaluate(`(async()=>{for(let i=4;i<=14;i++) hl.library.push({...hl.library[1],ref:'rlink:${motionRun}:'+i,candidate:i});const host=document.createElement('div');host.id='inline';document.body.append(host);const m=await import('/js/hyperlink-inline.js');m.mountMotions(host,{run:${q(motionRun)}},{sessionId:${q(fx.sid)},current:()=>true})})()`);
    ok(await wait("document.querySelectorAll('#inline .hl-strip-item').length===12 && /2/.test(document.querySelector('#inline .hl-sub')?.textContent||'')"), 'a job with many takes says how many more there are');

    await evaluate(`(async()=>{document.querySelector('#inline').replaceChildren();const m=await import('/js/hyperlink-inline.js');m.mountMotions(document.querySelector('#inline'),{run:${q(scene[0].run)}},{sessionId:${q(fx.sid)},current:()=>true})})()`);
    ok(await wait("document.querySelectorAll('#inline .hl-strip-item').length===1 && document.querySelector('#inline .hl-strip-item').textContent.includes('driver · guest')"), 'a scene is one picture with everybody in the conversation');

    // ---- without WebGL nobody is sent to a film that does not exist ---------------------------------------------------------------------------------
    // The surface of the last player is kept for a moment and would still draw.
    await wait('hl.contexts.every(c=>c.isContextLost())');
    await evaluate('hl.noGl=true');
    await click('#inline .hl-strip-item');
    ok(await wait("document.querySelector('#inline .hl-inline-stage').textContent.includes('画不了 3D')") && await evaluate("!/成片/.test(document.querySelector('#inline .hl-inline-stage').textContent)"), 'the conversation says why nothing plays and promises no film');
    await click('#hyperlinkProjectBtn');
    ok(await wait("!!document.querySelector('.hl-look-status .hl-sub') && !document.querySelector('.hl-media').hidden"), 'the panel opens without 3D');
    const said = await evaluate("document.querySelector('.hl-look-status').textContent+' | '+document.querySelector('.hl-media').textContent");
    ok(!/下面是渲染好的|上面的 3D/.test(said) && /还没有成片/.test(said), 'without a film the text points to none: ' + said);
    await evaluate("hl.library.forEach(row=>{row.previews=[]})");
    await watch({ durationMs: 2000, tracks: [layer(one, 0, 0, 2000)] });
    ok(await wait("document.querySelector('.hl-watch').textContent.includes('画不了 3D')") && await evaluate("!/成片/.test(document.querySelector('.hl-watch').textContent)"), 'neither does the timeline');

    ok(fx.exceptions.length === 0 && fx.consoleErrors.length === 0, 'browser clean ' + JSON.stringify([fx.exceptions, fx.consoleErrors]));
  } catch (error) {
    suite.fail(String(error?.stack || error) + ' ' + JSON.stringify(fx?.exceptions || []));
  } finally {
    if (fx) await fx.close();
  }
  suite.done({ exit: true });
})();
