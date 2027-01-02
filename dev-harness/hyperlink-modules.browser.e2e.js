'use strict';
// HyperLink in a real browser: the panel is loaded when it is opened, a motion is shown in 3D at once, and a component
// that is only known by its declaration gets cards, state, comparison and the timeline without any code of its own.
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { sampleWork, installPage, sha } = require('./lib/hyperlink-page-fixture');
const { motionFile } = require('./lib/motion-stage-fixture');
const suite = createRunner('HYPERLINK MODULES BROWSER');
const { ok } = suite;

(async () => {
  const work = await sampleWork(), { library, voices, motionRun, voiceRun } = work;
  const covered = work.clip(9, await motionFile({ frames: 90 }), { frames: 90 });   // in no list, long enough for a cover
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-hl-modules-', config: { newLook: false, stewardEnabledV1: false, uiMode: 'pro' },
      browserArgs: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
      prepare: async f => { f.sid = (await f.request('POST', '/api/sessions', { cwd: f.work, title: 'HyperLink' })).json.session.id; } });
    const { evaluate } = fx, wait = (expression, tries = 400) => fx.waitForEval(expression, tries), q = JSON.stringify;
    const click = selector => evaluate(`(()=>{const n=document.querySelector(${q(selector)});if(!n)throw Error('missing '+${q(selector)});n.click()})()`);
    const shot = async name => { const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE; if (dir && path.isAbsolute(dir)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot()); } };
    const scripts = `performance.getEntriesByType('resource').map(r=>r.name.split('/').pop()).filter(n=>/^(hyperlink|motion-stage).*\\.js$/.test(n))`;
    if (!await wait(`state?.currentSession?.id===${q(fx.sid)}`)) throw Error('thread did not open');
    const webgl = await evaluate("!!document.createElement('canvas').getContext('webgl2')");
    ok(webgl, 'this browser draws WebGL 2, so the player itself is tested');

    // ---- the home page stays light --------------------------------------------------------------------------------
    ok(await evaluate(`${scripts}.join()==='hyperlink-open.js'`), 'the home page asks for the opener and for no panel script');
    await installPage(evaluate, work);

    // ---- open: the frame at once, the content when it is there -------------------------------------------------------
    if (!await evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await wait("!!document.querySelector('#hyperlinkProjectBtn')?.getClientRects().length");
    await evaluate("performance.setResourceTimingBufferSize(5000)");   // the browser keeps 250 lines, and the page alone fills them
    ok(await evaluate(`${scripts}.length===1`), 'showing the entry still loads nothing');
    await evaluate("document.querySelector('#hyperlinkProjectBtn').dispatchEvent(new PointerEvent('pointerenter'))");
    ok(await wait(`${scripts}.includes('hyperlink-project.js') && !document.querySelector('.hl-dialog')`), 'pointing at the entry fetches the panel ahead of the click');
    await evaluate("(hl.hold=new Promise(r=>hl.go=r),1)");
    ok(await evaluate("(document.querySelector('#hyperlinkProjectBtn').click(),!!document.querySelector('.hl-dialog .modal-head h3')?.textContent)"), 'the frame stands in the same moment as the click');
    ok(await wait("document.querySelectorAll('.hl-nav [data-section]').length===6 && document.querySelector('.hl-content')?.getAttribute('aria-busy')==='true'"), 'the tabs can be used while the first list is still on its way');
    await evaluate('hl.hold=null;hl.go()');

    // ---- a motion in 3D ------------------------------------------------------------------------------------------------
    ok(await wait("!!document.querySelector('.hl-look .ms-view canvas') && document.querySelector('.hl-media').hidden"), 'the take opens in 3D and the film waits behind its tab');
    ok(await evaluate(`${scripts}.includes('motion-stage-gl.js') && !${scripts}.some(n=>/^hyperlink-(?:brief|timeline|sequence|set|costs|dialogue|watch)\\.js$/.test(n))`), 'the player came with the take, the planning pages did not');
    ok(await evaluate(`hl.reads[0]==='preview '+${q(library[0].view.ref)} && !hl.reads.some(r=>r==='master '+${q(library[0].ref)})`), 'the compact viewer file is read instead of the motion file');
    // Pixels: something is drawn, and it changes while it plays.
    const { decodePng } = require('./lib/png-grid');
    const drawn = async () => {
      const box = await evaluate("(()=>{const r=document.querySelector('.hl-look .ms-view').getBoundingClientRect();return {x:r.x+r.width*.2,y:r.y+50,width:r.width*.6,height:r.height-90}})()");
      const { pixels: data } = decodePng(await fx.screenshot(box));
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 420) n++;
      return { n, h: sha(data) };
    };
    const first = await drawn();
    ok(first.n > 400, 'the figure is on the picture: ' + JSON.stringify(first));
    ok(await wait("Number(document.querySelector('.ms-slider').value)>3"), 'it plays by itself');
    await click('.ms-play');
    ok(await evaluate("(async()=>{const v=document.querySelector('.ms-slider'),a=v.value;await new Promise(r=>setTimeout(r,250));return a===v.value})()"), 'pause holds the frame');
    ok(await evaluate("document.querySelector('.ms-caption').textContent==='左脚踩实' && document.querySelectorAll('.ms-chip').length===1 && document.querySelector('.ms-chip').textContent.includes('foot slides')"), 'the key pose is told under the picture and the warning is one click away');
    await click('.ms-chip');
    ok(await evaluate("document.querySelector('.ms-slider').value==='20' && document.querySelector('.ms-clock').textContent.startsWith('20 / 59')"), 'a marked place jumps to its frame');
    const still = await drawn();
    await evaluate("document.querySelector('.ms-view canvas').focus()");
    await fx.key('ArrowRight', { keyCode: 39 });
    await fx.key('ArrowRight', { keyCode: 39, modifiers: 8 });
    ok(await evaluate("document.querySelector('.ms-slider').value==='31'"), 'the arrow keys step by one frame and by ten with Shift');
    ok((await drawn()).h !== still.h, 'another frame is another picture');
    await fx.key('ArrowDown', { keyCode: 40 });
    ok(await evaluate("document.querySelector('.ms-slider').value==='20'"), 'up and down jump between marked poses');
    await fx.key('4', { keyCode: 52 });
    ok(await evaluate("document.querySelector('[data-view=top]').getAttribute('aria-pressed')==='true'"), 'number keys change the angle');
    ok(await evaluate("[...document.querySelectorAll('.ms button, .ms input, .ms select')].every(n=>(n.getAttribute('aria-label')||n.textContent).trim() || n.closest('label'))"), 'every control has a name');
    await evaluate("[...document.querySelectorAll('.ms-top > .ms-button')].find(b=>b.getAttribute('aria-expanded')==='false').click()");
    ok(await evaluate("!document.querySelector('.ms-menu').hidden && document.querySelector('.ms-menu').contains(document.activeElement)"), 'the display menu takes the focus');
    await fx.escape();
    ok(await evaluate("document.querySelector('.ms-menu').hidden && !!document.querySelector('.hl-dialog')"), 'Escape closes the menu, not the panel');

    // ---- pick a part, ask for a change ------------------------------------------------------------------------------------
    await evaluate("document.querySelector('.ms-view canvas').focus()");
    await fx.key('[', { keyCode: 219 });
    for (let i = 0; i < 8; i++) await fx.key('ArrowRight', { keyCode: 39 });
    await fx.key(']', { keyCode: 221 });
    ok(await evaluate("(()=>{const f=[...document.querySelectorAll('[data-group=interval] input[type=number]')].map(n=>n.value).slice(0,2).join();return f==='20,28' && document.querySelector('.hl-pickbar strong').textContent.includes('20') && document.querySelector('.hl-pickbar strong').textContent.includes('28')})()"),
      'the part picked on the track is the part of the edit form, first and last frame included');
    await shot('modules-pick');
    await click('.hl-pickbar [data-draft=edit]');
    ok(await wait("!document.querySelector('.hl-dialog')") && await evaluate(`(()=>{const v=document.querySelector('#promptInput').value;return v.includes(${q(library[0].ref)}) && v.includes('20') && v.includes('29')})()`), 'the wish lands in the message box and is not sent');
    ok(await wait("hl.contexts.length>0 && hl.contexts.every(c=>c.isContextLost())"), 'closing the panel gives every graphics context back');

    // ---- two takes in step, and the way without WebGL -----------------------------------------------------------------------
    await click('#hyperlinkProjectBtn');
    await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-look .ms')");
    await click('.hl-pinning button');
    await click('.hl-entry:nth-child(2)');
    ok(await wait(`hl.reads.includes('master '+${q(library[1].ref)}) && document.querySelector('.hl-entry:nth-child(2)').getAttribute('aria-pressed')==='true' && !!document.querySelector('.hl-look .ms')`), 'without a viewer file the motion file itself is shown');
    await click('.hl-pinning .primary');
    ok(await wait("!!document.querySelector('[data-layout=over]') && document.querySelectorAll('.ms-take').length===2"), 'both takes stand side by side with their names');
    await click('[data-layout=over]');
    ok(await wait("document.querySelector('[data-layout=over]').getAttribute('aria-pressed')==='true' && [...document.querySelectorAll('.ms-tag:not([hidden])')].length===2 && !document.querySelector('.ms-split')"), 'or are laid over each other');
    await shot('modules-overlay');
    ok(await evaluate("hl.contexts.filter(c=>!c.isContextLost()).length<=2"), 'old players do not keep their graphics context');
    // The surface of the last player is kept for the next one for a moment, then given back.
    await click('[data-section=history]');
    ok(await wait("hl.contexts.every(c=>c.isContextLost())"), 'without a player on screen the kept surface is given back too');
    await evaluate('hl.noGl=true');
    await click('[data-section=library]');
    ok(await wait("!!document.querySelector('.hl-look-status .hl-sub') && !document.querySelector('.hl-media').hidden && !document.querySelector('.hl-look .ms')"), 'a browser without WebGL shows the film section and says why');
    await evaluate('hl.noGl=false;hl.broken=true');
    await evaluate("import('/js/hyperlink-look.js').then(()=>1)");

    // ---- a module nobody wrote code for ---------------------------------------------------------------------------------------
    await evaluate('hl.broken=false');
    ok(await wait("document.querySelectorAll('.hl-shelves:not([hidden]) button').length===3"), 'a shelf per module with results or a valid declaration');
    await click('.hl-shelves [data-module=my-voice]');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-audio canvas') && document.querySelector('.hl-pane h4').textContent.includes('Good morning')"), 'its results are listed and the first one can be played');
    ok(await wait("document.querySelector('.hl-audio input').max==='1.5'"), 'the sound was read and measured');
    await click('.hl-audio .ms-play');
    ok(await wait("Number(document.querySelector('.hl-audio input').value)>.05"), 'and it plays');
    await click('.hl-entry:nth-child(2)');
    ok(await wait("document.querySelector('.hl-pane h4').textContent.includes('onerror') && document.querySelector('.hl-problems').textContent.includes('onerror')"), 'a hostile name and reason are shown as the text they are');
    ok(await evaluate("!window.hacked && !document.querySelector('.hl-dialog img[src=x]') && !/[\\u202a-\\u202e]/.test(document.querySelector('.hl-dialog').textContent)"), 'no markup of the module became a part of the page');
    await click('.hl-pinning button');
    await click('.hl-entry:nth-child(1)');
    await click('.hl-pinning .primary');
    ok(await wait("document.querySelectorAll('.hl-pair-files .hl-audio').length===2"), 'two results stand side by side');
    await click('[data-choice=B]');
    await wait("!!document.querySelector('[data-group=place]')");
    await evaluate("document.querySelector('[data-group=place]').open=true");
    await wait("document.querySelector('[data-group=place] select').options.length===1 && document.querySelector('[data-group=place] input').value==='main'");
    await click('[data-group=place] .primary');
    ok(await wait(`(()=>{const c=hl.calls.filter(c=>c.action==='select').at(-1);return c?.track==='main' && c.ref===${q(voices[0].ref)} && c.expectedRevision===0 && c.layers.length===1})()`), 'a first timeline takes one click');
    await click('.hl-entry:nth-child(2)');
    await wait("!!document.querySelector('[data-group=place]')");
    await evaluate("document.querySelector('[data-group=place]').open=true");
    await wait("document.querySelector('[data-group=place] select').value==='main'");
    const chooseTrack = value => evaluate(`(()=>{const pick=document.querySelector('[data-group=place] select');pick.value=${q(value)};pick.dispatchEvent(new Event('change'))})()`);
    const saves = await evaluate("hl.calls.filter(c=>c.action==='select').length");
    await chooseTrack('');
    await click('[data-group=place] .primary');
    ok(await wait("document.querySelector('[data-group=place] p[role=status]')?.textContent.includes('main')"), 'a taken name is identified for correction');
    ok(await evaluate(`hl.calls.filter(c=>c.action==='select').length===${saves}`), 'a new timeline cannot append to the existing main');
    await chooseTrack('main');
    await evaluate("(()=>{const at=document.querySelectorAll('[data-group=place] input')[1];at.value='1500'})()");
    await click('[data-group=place] .primary');
    ok(await wait(`(()=>{const c=hl.calls.filter(c=>c.action==='select').at(-1);return c.preserveLayers===true && c.addLayer?.ref===${q(voices[1].ref)} && c.addLayer.atMs===1500 && c.addLayer.lane==='audio' && c.expectedRevision===1})()`), 'the next file joins it as a layer at the chosen time');

    // ---- a transcript is checked by ear ------------------------------------------------------------------------------------------
    await click('.hl-shelves [data-module=asr]');
    ok(await wait("!!document.querySelector('.hl-pane .hl-audio') && document.querySelector('.hl-audio input').max==='1.2'"), 'a transcript plays the sound it was made from');
    ok(await evaluate("hl.calls.some(c=>c.action==='file' && c.ref===hl.spoken)"), 'and that sound was asked for by the reference of the transcript');
    await evaluate("hl.click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){hl.saved=this.download}");
    await click('[data-download=file]');
    ok(await wait("hl.saved==='heard.wav' && hl.reads.includes('master '+hl.spoken)"), 'Save as on a transcript downloads the verified recording');
    await evaluate('HTMLAnchorElement.prototype.click=hl.click');
    await evaluate('hl.lost=true');
    await click('[data-section=library]');
    ok(await wait("!document.querySelector('.hl-pane .hl-audio') && !!document.querySelector('.hl-pane .hl-file, .hl-pane .hl-file-face')"), 'without the sound it says so instead of failing');
    await evaluate('hl.lost=false');

    // ---- a timeline that can be watched ------------------------------------------------------------------------------------------
    await click('[data-section=timeline]');
    ok(await wait("!!document.querySelector('[data-go=watch]') && document.querySelectorAll('.hl-channel').length===2 && document.querySelector('.hl-cues')"), 'a timeline with a motion offers to be watched, and the words of the voice are cues');
    await evaluate("(()=>{window.sounds=[];const A=window.Audio;window.Audio=function(url){const a=new A(url);sounds.push(a);return a}})()");
    await click('[data-go=watch]');
    ok(await wait("!!document.querySelector('.hl-watch .ms') && window.sounds.length===1"), 'figure and sound are loaded together');
    ok(await wait("(()=>{const a=sounds[0],m=/([\\d.]+) s$/.exec(document.querySelector('.hl-watch .ms-clock').textContent);return !a.paused && Math.abs(Number(m[1])-.5-a.currentTime)<.25})()"), 'the sound runs half a second behind the start, as it is placed');
    await click('.hl-watch .ms-play');
    ok(await wait("sounds[0].paused"), 'pausing the picture pauses the sound');

    // ---- where jobs stand --------------------------------------------------------------------------------------------------------
    await click('[data-section=history]');
    ok(await wait("document.querySelectorAll('.hl-entry').length===4 && document.querySelector('.hl-run strong')?.textContent.includes('2')"), 'a waiting job tells its place in line');
    await click('.hl-entry:nth-child(2)');
    ok(await wait("document.querySelector('.hl-meter')?.getAttribute('aria-valuenow')==='40' && document.querySelector('.hl-run').textContent.includes('mixing')"), 'a running job tells its stage and how far it is');
    await click('.hl-entry:nth-child(3)');
    ok(await wait("document.querySelector('.hl-run[data-state=failed]')?.textContent.includes('not installed') && !!document.querySelector('.hl-run [data-draft=run]') && !window.hacked"), 'a failed job tells the reason and the next step');
    await shot('modules-failed');
    await click('.hl-run [data-draft=run]');
    ok(await wait("!document.querySelector('.hl-dialog')") && await evaluate("document.querySelector('#promptInput').value.includes('voice_status') && document.querySelector('#promptInput').value.includes('lost')"), 'the next step names the status tool of that module and the job');
    await evaluate(`import('/js/hyperlink-open.js').then(m=>m.openHyperLinkProject({run:${q(voiceRun)},history:true}))`);
    ok(await wait("!!document.querySelector('.hl-pane .hl-audio')"), 'a finished job plays its result in the record');
    await click('[data-section=studio]');
    ok(await wait("document.querySelector('.hl-modules')?.textContent.includes('tools.x.role') && document.querySelector('.hl-modules').textContent.includes('role is wrong') && !window.hacked"), 'a wrong declaration names the field and the reason');

    // ---- the same player inside the conversation ------------------------------------------------------------------------------------
    await evaluate("document.querySelector('.hl-dialog .modal-head button').click()");
    await evaluate(`(async()=>{const host=document.createElement('div');host.id='inline';document.body.append(host);const m=await import('/js/hyperlink-inline.js');await m.mountMotions(host,{run:${q(motionRun)}},{sessionId:${q(fx.sid)},current:()=>true})})()`);
    ok(await evaluate("document.querySelectorAll('#inline .hl-strip-item').length===2 && !document.querySelector('#inline .ms')"), 'the takes of a job stand in the conversation without a player running');
    await click('#inline .hl-strip-item');
    ok(await wait("!!document.querySelector('#inline .ms-view canvas')"), 'one click plays a take there');
    await click('#inline .hl-strip-item');
    ok(await wait("!document.querySelector('#inline .ms') && hl.contexts.every(c=>c.isContextLost())"), 'another click ends it and gives the graphics memory back');

    // ---- the conclusions of a job: one line each, a click shows the place, and a wish that starts nothing -----------------------------
    const told = { findings: [{ of: 0, code: 'clipping', status: 'failed', frames: [20, 28], text: 'The left hand is 4 cm inside the door. <img src=x onerror=hacked=1>', value: .04, unit: 'm', args: { part: 'left-hand', object: 'door' }, fix: 'Move the hand outward.' },
      { code: 'score', status: 'measured', value: 82, args: { rules: 2 }, text: 'Score 82 of 100.' }, { code: 'floor', status: 'passed', text: 'Both feet stay on the floor.' },
      { of: 0, code: 'slide', status: 'measured', level: 'warning', text: 'The left foot slides 0.2 m. <img src=x onerror=hacked=1>' }, { code: 'not_everything', status: 'inconclusive', text: 'This list is not everything.' }], findingsLeft: 3 };
    await evaluate(`Object.assign(hl.library[0],${q(told)},{checks:[{name:'scene_constraints',status:'failed'}]})`);
    await evaluate("document.querySelector('.hl-dialog .modal-head button')?.click()");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-findings li').length===3 && !!document.querySelector('.hl-look .ms')"), 'what is wrong stands in one list, also the check that the component left out');
    ok(await evaluate("(()=>{const t=document.querySelector('.hl-findings').textContent;const c=document.querySelector('.hl-findings [data-code=clipping]');return c.textContent.includes('身体陷进东西里了') && c.textContent.includes('左手 · 4 厘米 · 第 0.7 到 1.0 秒') && !c.textContent.includes('inside') && c.querySelector('button').title.includes('<img') && document.querySelector('.hl-findings [data-code=slide] .hl-finding-own').textContent.includes('<img') && t.includes('82') && t.includes('3') && t.includes('还有别的没列在这里') && !!document.querySelector('.hl-findings [data-status=warning] [data-draft=fix]') && !window.hacked && !document.querySelector('.hl-findings img') && !document.querySelector('.hl-findings [data-code=floor]')})()"), 'in the language of the page, with part, size and time; the sentence of the engine only as plain text; with the score, and what passed waits behind a button');
    ok(await evaluate("!document.querySelector('.hl-group[data-group=\"findings.numbers\"]').open && [...document.querySelectorAll('.hl-facts > *')].length===1"), 'the measurements behind it are closed, and above the player there is one word about it');
    await click('.hl-findings [data-code=clipping] .hl-finding-text');
    ok(await wait("document.querySelector('.ms-slider').value==='20' && document.querySelector('.hl-pickbar strong')?.textContent.includes('28')"), 'a click shows these frames in the player');
    await evaluate("document.querySelector('.hl-findings').scrollIntoView({block:'center'})");
    await shot('findings-take');
    await click('.hl-findings [data-go=findings]');
    ok(await evaluate("document.querySelectorAll('.hl-findings li').length===4 && !document.querySelector('.hl-findings [data-go=findings]')"), 'the rest comes on request');
    const callsBefore = await evaluate('hl.calls.length');
    await click('.hl-findings [data-code=clipping] [data-draft=fix]');
    ok(await wait("!document.querySelector('.hl-dialog')") && await evaluate(`(()=>{const v=document.querySelector('#promptInput').value;return v.includes(${q(library[0].ref)}) && v.includes('4 cm inside') && v.includes('Move the hand') && hl.calls.length===${callsBefore}})()`), 'the wish is a sentence in the message box, nothing was started');

    // ---- a cover, and the theme changes while it is drawn ----------------------------------------------------------------------------
    // Each theme has a picture of its own, on a tile of its own (motion-stage-poster.js): the corner tells which one it is.
    ok(await evaluate(`(async()=>{
      const { takePicture } = await import('/js/hyperlink-look.js'), root=document.documentElement, was=root.dataset.theme, item=${q(covered)};
      const corner=async url=>{ const image=new Image(); image.src=url; await image.decode(); const c=document.createElement('canvas'); c.width=image.width; c.height=image.height; const p=c.getContext('2d'); p.drawImage(image,0,0); return p.getImageData(1,1,1,1).data[0]>128?'light':'dark'; };
      hl.slow=300; root.dataset.theme='light'; const first=takePicture(item,${q(fx.sid)},new AbortController().signal);
      root.dataset.theme='dark'; const early=await first; hl.slow=0;
      const dark=await takePicture(item,${q(fx.sid)},new AbortController().signal); root.dataset.theme='light'; const light=await takePicture(item,${q(fx.sid)},new AbortController().signal);
      const got=[await corner(early),await corner(dark),await corner(light)].join(); root.dataset.theme=was; window.coverTones=got; return got==='light,dark,light';
    })()`), 'a cover keeps the theme for which it was asked: ' + await evaluate('window.coverTones'));

    // ---- without the motion component: an ordinary install ---------------------------------------------------------------------------
    await evaluate("hl.modules[0].available=false;hl.modules.find(m=>m.id==='asr').files=0;Object.assign(hl.modules[1],{bundled:true,nameEn:'Stage voice'})");
    await evaluate("document.querySelector('.hl-dialog .modal-head button')?.click()");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-pane .hl-audio')"), 'the panel opens on what there is');
    ok(await evaluate("!document.querySelector('.hl-shelves:not([hidden]) [data-module=motion]') && !/动作 *2|Motions? *2/.test(document.querySelector('.hl-above').textContent)"), 'and counts no motion that does not exist');
    ok(await evaluate("['brief','plans'].every(k=>document.querySelector('[data-section='+k+']').hidden) && !document.querySelector('[data-section=timeline]').hidden"), 'pages that need the motion component are put away, the timeline stays');
    await click('[data-section=studio]');
    ok(await wait("document.querySelector('.hl-modules')?.textContent.includes('role is wrong')"), 'the setup page still lists every component and its mistakes');
    ok(await wait("!!document.querySelector('[data-motion=missing]')") && await evaluate("!document.querySelector('[data-go=scan]') && !hl.calls.slice(-3).some(c=>c.action==='studio')"), 'says that the motion component is missing and asks it nothing');
    await evaluate("document.querySelector('.hl-dialog .modal-head button').click()");
    await evaluate("hl.modules.splice(1);hl.library.length=0;hl.none=true");
    await click('#hyperlinkProjectBtn');
    ok(await wait("!!document.querySelector('.hl-empty [data-motion=missing]')") && await evaluate("!document.querySelector('.hl-empty [data-go=brief]')"), 'an empty panel does not invite to make a motion that cannot be made');

    ok(fx.exceptions.length === 0 && fx.consoleErrors.length === 0, 'browser clean ' + JSON.stringify([fx.exceptions, fx.consoleErrors]));
  } catch (error) {
    suite.fail(String(error?.stack || error) + ' ' + JSON.stringify(fx?.exceptions || []));
  } finally {
    if (fx) await fx.close();
  }
  suite.done({ exit: true });
})();
