'use strict';
// Dragging a motion on its page, with a real mouse in a real browser. The page asks an invented engine that moves only the pulled part;
// the real one: unit/motion-drag-engine.test.js, the door of the workbench: motion-drag.e2e.js.
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { viewFile } = require('./lib/motion-stage-fixture');
const { sampleWork, installPage } = require('./lib/hyperlink-page-fixture');
const suite = createRunner('MOTION DRAG BROWSER');
const { ok } = suite;

// In the page: the helper of the engine as far as the page can tell. drag.asked: every question; drag.slow: ms for a move; drag.says: what
// a check finds; drag.refuse: a code for the next question of that kind; drag.gone: the next move finds the helper gone; drag.wake: ms until it
// is open; drag.hold: a promise that [Keep] waits for; drag.things: what is held.
function fakeEngine(evaluate, character) {
  return evaluate(`(()=>{
    const character=${JSON.stringify(character)}, frames=60, n=22, joint={'left-hand':20,'right-hand':21,hips:0,'left-foot':7,'right-foot':8}, real=window.fetch;
    const bytes=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0)).buffer, b64=a=>{ let s=''; for (const b of new Uint8Array(a.buffer)) s+=String.fromCharCode(b); return btoa(s); };
    const origins=new Float32Array(bytes(character.origins)), offsets=new Int16Array(bytes(character.positions));
    window.drag={asked:[],slow:25,wake:60,says:{},refuse:{},gone:false,mayKeep:true,kept:0,hold:null,things:[],made:new Map()};
    const calm={slideMetres:.12,beyondDegrees:0,beyondJoint:'left-elbow',beyondFrame:0};
    const picture=(drags,first,end)=>{
      const o=origins.slice(first*3,end*3), p=offsets.slice(first*n*3,end*n*3);
      for (const d of drags) for (let f=first;f<end;f++) {
        const u=Math.min(1,Math.abs(f-d.frame)/d.reach), w=1-u*u*(3-2*u), j=joint[d.part];
        for (let k=0;k<3;k++) {
          const by=(d.position[k]-origins[d.frame*3+k]-offsets[(d.frame*n+j)*3+k]/1000)*w;
          if (d.part==='hips') o[(f-first)*3+k]+=by; else p[((f-first)*n+j)*3+k]+=Math.round(by*1000);
        }
      }
      return {first,end,origins:b64(o),positions:b64(p)};
    };
    window.fetch=async(url,o)=>{
      if (String(url)!=='/api/hyperlink/drag') return real(url,o);
      const a=JSON.parse(o.body), no=code=>Response.json({ok:false,code,error:{code,message:'no'}},{status:409});
      drag.asked.push({...a,at:performance.now()});
      if (drag.refuse[a.action]) { const code=drag.refuse[a.action]; delete drag.refuse[a.action]; return no(code); }
      if (a.action==='open') { await new Promise(r=>setTimeout(r,drag.wake)); return Response.json({ok:true,drag:'d'.repeat(32),mayKeep:drag.mayKeep,frames,fps:30,character,before:calm,things:drag.things}); }
      if (a.action==='close') return Response.json({ok:true});
      if (drag.gone && a.action==='move') { drag.gone=false; return no('rlink.drag_gone'); }
      if (a.action==='kept') return (await drag.made.get(a.key))?.clone() || Response.json({ok:true,none:true});
      if (a.action==='keep') {
        const work=(async()=>{
          await new Promise(r=>setTimeout(r,300)); await drag.hold;
          if (drag.fails) { drag.fails=false; return no('rlink.drag_unkept'); }
          const run=(++drag.kept).toString(16).padStart(32,'e'), made={...hl.library.at(-1),ref:'rlink:'+run+':1',run,candidate:undefined,operation:'motion_compose'};
          hl.library.unshift(made);
          return Response.json({ok:true,ref:made.ref,run,sha256:made.sha256,steps:a.drags.some(d=>d.part==='hips')&&a.drags.some(d=>d.part!=='hips')?2:1});
        })();
        drag.made.set(a.key,work);
        return (await work).clone();
      }
      await new Promise(r=>setTimeout(r,drag.slow));
      const first=Math.max(0,Math.min(...a.drags.map(d=>d.frame-d.reach))), end=Math.min(frames,Math.max(...a.drags.map(d=>d.frame+d.reach))+1);
      return Response.json({ok:true,...picture(a.drags,a.action==='check'?0:first,a.action==='check'?frames:end),short:[],moved:[],before:calm,...drag.says,after:{...calm,...drag.says.after}});
    };
  })()`);
}

(async () => {
  const work = await sampleWork(), shown = await viewFile({ frames: 60 });
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-motion-drag-', config: { stewardEnabledV1: false, uiMode: 'pro', locale: 'zh-CN' },
      browserArgs: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      prepare: async f => { f.sid = (await f.request('POST', '/api/sessions', { cwd: f.work, title: 'HyperLink' })).json.session.id; } });
    const { evaluate } = fx, wait = (expression, tries = 400) => fx.waitForEval(expression, tries), q = JSON.stringify, sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const click = selector => evaluate(`(()=>{const n=document.querySelector(${q(selector)});if(!n)throw Error('missing '+${q(selector)});n.click()})()`);
    const shot = async name => { const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE; if (dir && path.isAbsolute(dir)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot()); } };
    const said = () => evaluate("document.querySelector('.md-panel')?.innerText || document.querySelector('.md-wait')?.innerText || ''");
    const middle = selector => evaluate(`(()=>{const r=document.querySelector(${q(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    // The picture takes its size and its first view in a few steps. Nobody presses a button that still moves.
    const settled = async selector => { let before = ''; for (let i = 0; i < 100; i++) { const now = JSON.stringify(await middle(selector)); if (now === before) return JSON.parse(now); before = now; await sleep(90); } throw Error('does not stand still: ' + selector); };
    const mouse = (type, [x, y], more) => fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
    const checked = () => wait("/检查过了/.test(document.querySelector('.md-status')?.textContent||'')");
    const asked = kind => evaluate(`drag.asked.filter(a=>a.action===${q(kind)})`);
    // Presses, moves in steps and lets go. `held` runs before the button is let go.
    const pull = async (selector, dx, dy, { steps = 8, held, pause = 16, more, back = false } = {}) => {
      const from = await settled(selector);
      await mouse('mouseMoved', from, { button: 'none', buttons: 0 }); await mouse('mousePressed', from, more);
      const hit = await evaluate(`(()=>{const n=document.querySelector(${q(selector)}),at=document.elementFromPoint(${from[0]},${from[1]}),r=n.getBoundingClientRect();return n.classList.contains('md-held')?'':JSON.stringify([at?.className,at?.dataset?.part,r.x+r.width/2,r.y+r.height/2,${from[0]},${from[1]},n.disabled])})()`);
      if (hit) throw Error(selector + ' was not taken: ' + hit);
      for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', [from[0] + dx * i / steps, from[1] + dy * i / steps], more); await sleep(pause); }
      if (held) await held();
      if (back) await mouse('mouseMoved', from, more);
      await mouse('mouseReleased', back ? from : [from[0] + dx, from[1] + dy], more);
    };
    if (!await wait(`state?.currentSession?.id===${q(fx.sid)}`)) throw Error('thread did not open');
    await installPage(evaluate, work);
    await fakeEngine(evaluate, shown.characters[0]);
    if (!await evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    await wait("!!document.querySelector('#hyperlinkProjectBtn')?.getClientRects().length");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')"), 'a motion of one person offers to be dragged');

    // ---- what refuses, in plain words --------------------------------------------------------------------------------------------
    await evaluate("drag.refuse.open='rlink.drag_none'");
    await click('[data-go=drag]');
    ok(await wait("/要靠动作引擎来算/.test(document.querySelector('.md-wait')?.textContent||'')"), 'without the engine the page says that dragging needs it: ' + await said());
    await evaluate("[...document.querySelectorAll('.md-wait button')].at(-1).click()");
    ok(await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')"), 'and the take stands there again');

    await evaluate('drag.wake=500'); await click('[data-go=drag]'); await sleep(100);
    const closed = (await asked('close')).length;
    await evaluate("[...document.querySelectorAll('.md-wait button')].at(-1).click()"); await sleep(100);
    ok((await asked('close')).length === closed && await wait(`drag.asked.filter(a=>a.action==='close').length===${closed + 1}`), 'left while the engine was getting ready: it is sent away as soon as its number is known');
    await evaluate('drag.wake=60'); await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')");

    await evaluate('hl.looking=true'); await click('[data-section=history]'); await click('[data-section=library]');
    await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]') && !!document.querySelector('.hl-home:not([hidden])')");
    const opened = (await asked('open')).length;
    await click('[data-go=drag]');
    ok(await wait("/只能看，不能拖/.test(document.querySelector('.hl-look-status')?.textContent||'')") && (await asked('open')).length === opened, 'works that are only for looking say so, and nobody is asked');
    await evaluate('hl.looking=undefined'); await click('[data-section=history]'); await click('[data-section=library]');
    await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]') && !document.querySelector('.hl-home:not([hidden])')");

    // ---- five handles --------------------------------------------------------------------------------------------------------------
    await evaluate("(()=>{const p=document.querySelector('.ms-play');if(p.getAttribute('aria-label')==='暂停')p.click();const s=document.querySelector('.ms-slider');s.value=30;s.dispatchEvent(new Event('input',{bubbles:true}))})()");
    await click('[data-go=drag]');
    ok(await wait("document.querySelectorAll('.md-handle:not([hidden])').length===5"), 'two hands, two feet and the hips have a handle');
    ok(await evaluate("document.querySelector('.ms-slider').value==='30' && document.querySelector('.ms-play').getAttribute('aria-label')!=='暂停'"), 'it stands still on the frame that was open');
    ok(await evaluate("[...document.querySelectorAll('.md-handle')].every(b=>b.getAttribute('aria-label')?.includes('方向键'))") && /两只手、两只脚、胯/.test(await said()), 'each says what it is, and the line below says how');
    await settled('[data-part=hips]');
    const apart = await wait("(()=>{const b=[...document.querySelectorAll('.md-handle')].map(n=>n.getBoundingClientRect()),v=document.querySelector('.ms-view').getBoundingClientRect();return b.every(r=>r.x>v.x&&r.right<v.right&&r.y>v.y&&r.bottom<v.bottom)&&Math.min(b[3].y,b[4].y)>b[2].y+40})()");
    ok(apart, 'they lie on the picture, the feet below the hips'); await shot('drag-open');

    // ---- pulled and brought back: no drag, and the figure stands as it did ----------------------------------------------------------------
    const still = "[...document.querySelectorAll('.md-handle')].map(n=>{const r=n.getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)}).join(' ')", stood = await evaluate(still);
    await pull('[data-part=left-hand]', 40, -20, { held: () => fx.key('Escape', { keyCode: 27 }) });
    ok(await wait(`${still}===${q(stood)}`) && !(await asked('check')).length, 'Escape leaves the stage open and cancels the gesture');
    await pull('[data-part=left-hand]', 70, -60, { back: true, held: async () => { for (const until = Date.now() + 9 * 1000; Date.now() < until && !(await asked('move')).length;) await sleep(20); await sleep(80); } });
    await sleep(300); await evaluate("(()=>{const s=document.querySelector('.ms-slider');s.value=30;s.dispatchEvent(new Event('input',{bubbles:true}))})()"); await sleep(300);   // drawn anew: the handles lie where the figure is
    ok(await wait(`${still}===${q(stood)}`) && await evaluate("document.querySelector('[data-go=keep]').disabled && document.querySelector('[data-go=undo]').disabled && !document.querySelector('.md-status').textContent"), 'a hand that is brought back to its start is no drag, and the figure is not left in the moved pose');
    await evaluate("document.querySelector('[data-part=left-hand]').focus()");
    for (const [key, keyCode] of [['ArrowUp', 38], ['ArrowUp', 38], ['ArrowDown', 40], ['ArrowDown', 40]]) { await fx.key(key, { keyCode }); await sleep(60); }
    ok(await wait(`${still}===${q(stood)} && document.querySelector('[data-go=keep]').disabled`), 'the same with the arrow keys');
    await evaluate('drag.asked=[]');

    // ---- pull a hand: the engine is asked along, the hand is where the pointer is ----------------------------------------------------
    const start = await settled('[data-part=right-hand]');
    let during = null;
    await pull('[data-part=right-hand]', 90, -110, { steps: 40, held: async () => { await sleep(120); during = { at: await middle('[data-part=right-hand]'), moves: await asked('move'), words: await said(), band: await evaluate("(()=>{const r=document.querySelector('.md-reach'),t=document.querySelector('.ms-track').getBoundingClientRect(),b=r.getBoundingClientRect();return {hidden:r.hidden,from:(b.x-t.x)/t.width*59,to:(b.right-t.x)/t.width*59}})()"), picture: (await shot('drag-hand'), true) }; } });
    ok(Math.abs(during.at[0] - start[0] - 90) < 2 && Math.abs(during.at[1] - start[1] + 110) < 2, 'the handle is under the pointer ' + JSON.stringify([start, during.at]));
    const span = (during.moves.at(-1).at - during.moves[0].at) / 1000, pace = (during.moves.length - 1) / span;
    ok(during.moves.length >= 5, `the engine is asked along, not only at the end (${during.moves.length} times, ${pace.toFixed(1)} a second with a picture that no graphics card draws)`);
    ok(during.moves.every((m, i, all) => !i || m.at - all[i - 1].at > 20), 'one question at a time');
    ok(during.moves.every(m => m.drags.length === 1 && m.drags[0].part === 'right-hand' && m.drags[0].frame === 30 && m.drags[0].reach === 15), 'it says which part, which frame and how far');
    ok(/右手：抬高 \d+ 厘米/.test(during.words) && /第 30 帧，影响第 15 到 45 帧/.test(during.words), 'the line below tells it in words: ' + during.words.split('\n')[0]);
    ok(!during.band.hidden && Math.abs(during.band.from - 15) < .6 && Math.abs(during.band.to - 45) < .6, 'and the track shows its reach ' + JSON.stringify(during.band));
    ok(await evaluate("(()=>{const k=document.querySelector('[data-go=keep]').getBoundingClientRect(),p=document.querySelector('[data-go=keep]').closest('.hl-pane').getBoundingClientRect();return k.bottom<=p.bottom})()"), 'the buttons are in sight without scrolling');
    ok(await evaluate("document.querySelector('[data-go=keep]').disabled || /检查过了/.test(document.querySelector('.md-status').textContent)"), 'nothing can be kept before the check is through');
    ok(await checked() && await evaluate("!document.querySelector('[data-go=keep]').disabled"), 'after letting go the whole motion is checked, then it can be kept');
    const words = await said();
    ok(/脚贴着地滑：原来 12 厘米，现在 12 厘米/.test(words) && /关节拧过头：原来最多 0 度，现在最多 0 度/.test(words), 'both numbers stand there, before and after');
    const last = (await asked('check')).at(-1);
    ok(JSON.stringify(last.drags) === JSON.stringify((await asked('move')).at(-1).drags) && Math.abs((await middle('[data-part=right-hand]'))[1] - during.at[1]) < 2, 'the check asks for the same list, and nothing jumps');
    ok(await evaluate("[...document.querySelectorAll('.md-panel [hidden]')].length>0 && document.querySelector('.md-list').hidden"), 'one drag needs no list');

    // ---- nearer and farther -----------------------------------------------------------------------------------------------------------
    ok(await evaluate("[...document.querySelectorAll('.md-grip')].map(g=>g.getAttribute('aria-valuenow')).join()==='15,45'"), 'the two grips expose the start and end');
    const far = (await asked('check')).at(-1).drags[0].position;
    await pull('[data-part=right-hand]', 0, 30, { more: { modifiers: 8 } });
    await checked();
    ok((await asked('check')).at(-1).drags.length===1, 'editing the same hand and frame replaces its target');
    const deep = (await asked('check')).at(-1).drags.at(-1).position, moved = Math.hypot(...deep.map((v, k) => v - far[k]));
    ok(moved > .05 && Math.abs(deep[1] - far[1]) < moved * .6, 'with Shift the hand comes nearer instead of going down ' + JSON.stringify([far, deep]));
    await click('[data-go=undo]'); await checked();

    // ---- beside a good drag, one that goes back to its start --------------------------------------------------------------------------------------
    const whole = async () => await checked() && /原来 12 厘米，现在 12 厘米/.test(await said()) && await evaluate("!document.querySelector('[data-go=keep]').disabled && document.querySelector('.md-list').hidden") && (await asked('check')).at(-1).drags.length === 1;
    let while2 = null;
    await pull('[data-part=left-hand]', 40, 0, { back: true, held: async () => { await sleep(60); while2 = [await evaluate("document.querySelector('.md-status').textContent"), await evaluate("document.querySelector('[data-go=keep]').disabled")]; } });
    ok(!while2[0] && while2[1] === true, 'while a hand is pulled nothing is said to be checked, and nothing can be kept ' + JSON.stringify(while2));
    ok(await wait("/厘米/.test(document.querySelector('.md-numbers').textContent)") && await whole(), 'there and back with the mouse: the one drag that is left is checked again, with both numbers');
    await evaluate("document.querySelector('[data-part=left-hand]').focus()");
    await fx.key('ArrowUp', { keyCode: 38 }); await wait("/左手/.test(document.querySelector('.md-now').textContent)"); await checked();
    await fx.key('ArrowDown', { keyCode: 40 });
    ok(await wait("/右手/.test(document.querySelector('.md-now').textContent) && /厘米/.test(document.querySelector('.md-numbers').textContent)") && await whole(), 'there and back with the keys: the same');

    // ---- the reach ----------------------------------------------------------------------------------------------------------------
    const wide = await evaluate("document.querySelector('.ms-track').getBoundingClientRect().width/59*10");
    await pull('.md-grip[data-end=out]', wide, 0);
    ok(await checked() && (await asked('check')).at(-1).drags[0].reach === 25 && /影响第 5 到 55 帧/.test(await said()), 'an end pulled outwards widens it on both sides');
    ok(await evaluate("document.querySelector('.ms-slider').value==='30'"), 'and the frame stays');
    await evaluate("document.querySelector('.md-grip[data-end=in]').focus()"); await fx.key('ArrowRight', { keyCode: 39 });
    ok(await checked() && (await asked('check')).at(-1).drags[0].reach === 24, 'the arrow keys do the same');

    // ---- more than one: a list, undo, and what is wrong --------------------------------------------------------------------------------
    await evaluate("drag.says={after:{slideMetres:.31,beyondDegrees:36,beyondJoint:'right-ankle',beyondFrame:33},short:[{drag:1,part:'left-foot',frame:30,metres:.142}],slipped:[{part:'right-foot',frame:41,metres:.031}],turned:[{joint:'right-ankle',frame:33,before:0,after:36},{joint:'left-knee',frame:28,before:4.6,after:12.2}]}");
    await pull('[data-part=hips]', 0, 40);
    await wait("/右脚踝/.test(document.querySelector('.md-panel').innerText)");
    const wrong = await said(); await shot('drag-worse');
    ok(/现在 31 厘米/.test(wrong) && /现在最多 36 度/.test(wrong) && /右脚踝，第 33 帧/.test(wrong) && /左脚够不到：第 30 帧还差 14\.2 厘米/.test(wrong) && /右脚贴着地多滑了 3\.1 厘米，第 41 帧前后/.test(wrong) && /比原来拧得更过：左膝 12 度（第 28 帧，原来 5 度）/.test(wrong), 'feet that slide more, a joint turned too far and a place out of reach are named');
    ok(await evaluate("document.querySelectorAll('.md-worse').length===2 && !document.querySelector('[data-go=keep]').disabled") && /你仍然可以留下/.test(wrong), 'they are marked, and the person decides');
    ok(await evaluate("document.querySelectorAll('.md-list li').length===2 && !document.querySelector('.md-list').hidden") && (await asked('check')).at(-1).drags.length === 2, 'two drags are a list, and both are computed from the motion itself');
    await evaluate("(()=>{drag.says={};const b=document.querySelector('.md-list button');b.focus();b.click()})()"); await sleep(60);
    ok(await evaluate("document.activeElement.closest('.md-list li')===document.querySelector('.md-list li') && document.activeElement.getAttribute('aria-pressed')==='true'"), 'a drag that is chosen in the list keeps the keyboard');
    await click('[data-go=undo]');
    ok(await wait("document.querySelector('.md-list').hidden && /右手/.test(document.querySelector('.md-now').textContent)") && await checked() && (await asked('check')).at(-1).drags.length === 1, 'undo takes off the last one');

    // ---- a keyboard is enough -----------------------------------------------------------------------------------------------------------
    await evaluate("document.querySelector('[data-part=left-foot]').focus()");
    for (let i = 0; i < 6; i++) { await fx.key('ArrowUp', { keyCode: 38 }); await sleep(40); }
    ok(await wait("/左脚：抬高/.test(document.querySelector('.md-now').textContent)") && await checked() && await evaluate("document.querySelectorAll('.md-list li').length===2"), 'six presses of a key are one drag ' + await evaluate("document.querySelector('.md-now').textContent"));
    ok(await evaluate("document.querySelector('.ms-slider').value==='30'"), 'and the arrow keys do not leave the frame');

    // ---- a helper that has ended, an engine that does not answer ----------------------------------------------------------------------------
    const opens = (await asked('open')).length;
    let waking = false;
    await evaluate('(drag.gone=true,drag.wake=700)');
    await pull('[data-part=left-hand]', -30, -20, { held: async () => { waking = await wait("/动作引擎正在准备/.test(document.querySelector('.md-status').textContent)", 40); } });
    ok(waking, 'the engine is started again, and the page says so while the figure waits'); await evaluate('drag.wake=60');
    ok(await checked() && (await asked('open')).length === opens + 1 && await evaluate("document.querySelectorAll('.md-list li').length===3"), 'a helper that has gone is opened again and nothing is lost');
    await evaluate("drag.refuse.check='rlink.drag_failed'");
    await pull('[data-part=left-hand]', 12, 0);
    ok(await wait("/没有答上来/.test(document.querySelector('.md-status').textContent)") && await evaluate("document.querySelector('[data-go=keep]').disabled"), 'an engine that does not answer is told, and nothing can be kept');
    await evaluate("[...document.querySelectorAll('.md-status button')].at(-1).click()");
    ok(await checked(), 'and it can be asked once more');
    await evaluate("document.querySelector('[data-part=left-hand]').focus()"); await fx.key('z', { keyCode: 90, modifiers: 2 });
    ok(await wait("document.querySelectorAll('.md-list li').length===3") && await checked(), 'Ctrl+Z takes back the last one too');

    // ---- leaving loses nothing ------------------------------------------------------------------------------------------------------------
    await click('[data-go=leave]');
    ok(await wait("!document.querySelector('.md-panel') && !!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')") && (await asked('close')).length >= 1, 'leaving shows the take as it is, and ends the helper');
    ok(await evaluate("document.querySelector('.ms-slider').value==='30'"), 'on the same frame');
    await click('[data-go=drag]');
    ok(await wait("document.querySelectorAll('.md-list li').length===3") && await checked(), 'coming back, the three drags are still there');

    // ---- keep ---------------------------------------------------------------------------------------------------------------------------------
    await evaluate("drag.refuse.keep='rlink.drag_unkept'");
    await click('[data-go=keep]');
    ok(await wait("/没有做成/.test(document.querySelector('.md-status').textContent)") && await evaluate("!document.querySelector('[data-go=keep]').disabled && document.querySelectorAll('.md-list li').length===3"), 'a version that was not made is told, and the drags stay');
    await evaluate("(()=>{const k=document.querySelector('[data-go=keep]');k.click();k.click()})()");
    ok(await wait("/存好了/.test(document.querySelector('.md-status').textContent)") && await evaluate('drag.kept===1'), 'kept once, also when it is pressed twice: ' + await evaluate("document.querySelector('.md-status').innerText"));
    const keys = (await asked('keep')).map(a => a.key);
    ok(keys.length === 2 && new Set(keys).size === 1 && /^[a-f0-9]{32}$/.test(keys[0]), 'a second try asks for the same list under the same key: the workbench knows what is made already');
    ok(await wait("document.querySelectorAll('.hl-entry').length===3"), 'the list beside it has the new version, also when the person stays');
    await evaluate("document.querySelector('.md-list button').click()"); await sleep(100);
    ok(await evaluate("[...document.querySelectorAll('.md-handle')].every(b=>b.disabled) && document.querySelector('[data-go=keep]').disabled && /存好了/.test(document.querySelector('.md-status').textContent)"), 'what was kept is not changed any more, and looking at a drag of the list takes nothing away');
    await evaluate("[...document.querySelectorAll('.md-status button')].at(-1).click()");
    ok(await wait(`document.querySelectorAll('.hl-entry').length===1 && !!document.querySelector('.hl-look .ms') && !document.querySelector('.md-panel')`), 'the new version opens');
    const { sessionId, ref, sha256 } = (await asked('open')).at(-1);
    const savedScope = JSON.stringify([sessionId, ref, sha256]);
    ok(await evaluate(`!JSON.parse(localStorage.getItem('ruyi.motionDrags')||'{}')[${q(savedScope)}]`), 'and the kept list is put away');

    // ---- kept, and the person goes on: the version comes into the list by itself -----------------------------------------------------------------------
    const start2 = async () => { await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')"); await click('[data-go=drag]'); return await wait("document.querySelectorAll('.md-handle:not([hidden])').length===5"); };
    const status = () => evaluate("document.querySelector('.md-status')?.innerText||''"), foot = () => evaluate("document.querySelector('.hl-folder').parentElement.innerText"), entries = () => evaluate("document.querySelectorAll('.hl-entry').length");
    await click('[data-section=history]'); await click('[data-section=library]'); await wait("document.querySelectorAll('.hl-entry').length===3");
    await start2(); await pull('[data-part=right-hand]', 40, -30); await checked();
    await evaluate("(()=>{drag.hold=new Promise(r=>drag.go=r)})()"); await click('[data-go=keep]'); await wait("/正在做新的一版/.test(document.querySelector('.md-status').textContent)");
    await click('[data-go=leave]'); await wait("!!document.querySelector('.hl-look .ms')");
    const openTake = await evaluate("document.querySelector('.hl-entry[aria-pressed=true]').innerText");
    ok(await entries() === 3, 'left while it is made: nothing is there yet');
    ok(await start2() && await wait("/正在做新的一版/.test(document.querySelector('.md-status').textContent)") && await sleep(500) === undefined && await evaluate("document.querySelector('[data-go=keep]').disabled && [...document.querySelectorAll('.md-handle')].every(b=>b.disabled) && /右手：抬高/.test(document.querySelector('.md-now').textContent)") && /正在做新的一版/.test(await status()), 'whoever comes back meanwhile sees the drags and that the version is being made, and cannot keep them once more: ' + await status());
    await click('[data-go=leave]'); await wait("!!document.querySelector('.hl-look .ms')");
    await evaluate('(drag.go(),drag.hold=null)');
    ok(await wait("document.querySelectorAll('.hl-entry').length===4") && await wait("/拖出来的新一版做好了，在列表里/.test(document.querySelector('.hl-folder').parentElement.innerText)"), 'the version joins the list, and a line below says so: ' + (await foot()).replace(/\s+/g, ' '));
    // The fixture has four separate works (no version series).
    ok(await evaluate(`document.querySelector('.hl-entry[aria-pressed=true]').innerText===${q(openTake)} && !!document.querySelector('.hl-look .ms')`) &&
      await evaluate("document.querySelector('.hl-search [role=status]').textContent==='共 4 件'") &&
      await evaluate("document.querySelector('.hl-shelves [data-module=motion] .hl-id').textContent==='4'"), 'what was open stays open, and the count is right');
    await shot('drag-came');
    await start2();
    ok(await evaluate("!document.querySelector('.md-reach:not([hidden])') && document.querySelector('[data-go=keep]').disabled") && await evaluate("!localStorage.getItem('ruyi.motionDrags')||localStorage.getItem('ruyi.motionDrags')==='{}'"), 'the kept list is not offered again');
    // The window is closed while a version is made, and opened again before it is done.
    await pull('[data-part=left-hand]', -40, -30); await checked();
    const sourceRef = (await asked('open')).at(-1).ref, prior = (await asked('keep')).length;
    await evaluate("(()=>{drag.hold=new Promise(r=>drag.go=r)})()"); await click('[data-go=keep]');
    ok(await wait(`drag.asked.filter(a=>a.action==='keep').length===${prior + 1}`), 'the save started before closing');
    const pendingKey = (await asked('keep')).at(-1).key;
    await evaluate("document.querySelector('.hl-folder').closest('.modal-backdrop,[role=dialog]').querySelector('.modal-head button').click()"); await wait("!document.querySelector('.hl-folder')");
    await click('#hyperlinkProjectBtn'); await wait("document.querySelectorAll('.hl-entry').length===4");
    // Reopening selects the newest take. Drags belong to the source ref even when two takes share the same bytes.
    await evaluate(`document.querySelectorAll('.hl-entry')[hl.library.findIndex(row=>row.ref===${q(sourceRef)})].click()`);
    ok(await start2() && (await asked('open')).at(-1).ref === sourceRef &&
      await wait(`drag.asked.some(a=>a.action==='kept' && a.key===${q(pendingKey)}) && /正在做新的一版/.test(document.querySelector('.md-status').textContent)`), 'the reopened source asks about the pending save');
    await evaluate('(drag.go(),drag.hold=null)');
    ok(await wait("/存好了/.test(document.querySelector('.md-status').textContent)") && await evaluate('drag.kept===3') && await wait("document.querySelectorAll('.hl-entry').length===5"), 'also in a window that was opened since: it says that the version is there, and there is one');
    await click('[data-go=leave]'); await start2();
    // It fails while nobody looks.
    await pull('[data-part=left-hand]', -40, -30); await checked(); await evaluate('drag.fails=true'); await click('[data-go=keep]'); await click('[data-go=leave]');
    ok(await wait("/没有做成/.test(document.querySelector('.hl-folder').parentElement.innerText)") && await entries() === 5, 'a version that failed is told there, too');
    await start2();
    ok(await wait("/没有做成/.test(document.querySelector('.md-status').textContent)") && await evaluate("document.querySelector('[data-go=keep]').disabled===false && document.querySelector('[data-go=undo]').disabled") && /上次拖的 1 笔还在/.test(await status()) && (await asked('kept')).at(-1).key===(await asked('keep')).at(-1).key, 'and its drags are still there: ' + await status());
    await click('[data-go=leave]');

    // ---- a full list can be kept, as the page says ------------------------------------------------------------------------------------------------------
    await evaluate("localStorage.setItem('ruyi.motionDrags',JSON.stringify({[JSON.stringify((({sessionId,ref,sha256})=>[sessionId,ref,sha256])(drag.asked.findLast(a=>a.action==='open')))]:{at:Date.now(),drags:Array.from({length:24},(_,i)=>({id:String(i).padStart(16,'0'),part:'left-hand',frame:i*2,reach:3,position:[0,1.2,0],from:[0,1,0]}))}}))");
    await start2(); await checked(); await pull('[data-part=right-foot]', 10, -10).catch(() => {});
    ok(/一次最多拖 24 笔，先留下或撤回几笔/.test(await status()) && await evaluate("!document.querySelector('[data-go=keep]').disabled"), 'a full list says so, and can be kept: ' + await status());
    ok(await evaluate("document.querySelector('[data-go=undo]').disabled"), 'another window does not inherit undo operations');
    await click('[data-go=leave]');
    await evaluate("localStorage.setItem('ruyi.motionDrags','{}')");

    // ---- what a hand holds ---------------------------------------------------------------------------------------------------------------------------
    await evaluate("drag.things=[{name:'crate',held:[['right-hand',0,60]]}]"); await start2();
    await pull('[data-part=left-hand]', -30, -20); await checked(); const alone = await said();
    await pull('[data-part=right-hand]', 30, -20, { held: async () => { ok(/「crate」会跟着右手一起动。这里没有画它，也没有检查它/.test(await said()), 'a thing that goes with the hand is not shown at its old place, and the page says so at once'); await shot('drag-held'); } });
    ok(!/crate/.test(alone) && await checked() && /「crate」会跟着右手/.test(await said()), 'also after the check; the other hand leaves it alone');
    await click('[data-go=undo]'); await checked(); await click('[data-go=undo]'); await click('[data-go=leave]'); await evaluate('drag.things=[]');

    // ---- a thread that only looks, English, a narrow window --------------------------------------------------------------------------------------
    await evaluate('drag.mayKeep=false');
    await wait("!!document.querySelector('.hl-look .ms') && !!document.querySelector('[data-go=drag]')"); await click('[data-go=drag]');
    await wait("document.querySelectorAll('.md-handle:not([hidden])').length===5");
    await pull('[data-part=right-foot]', 20, -20);
    ok(await wait("/只看不动/.test(document.querySelector('.md-status').textContent)") && await evaluate("document.querySelector('[data-go=keep]').disabled"), 'a thread that only looks can try it and keeps nothing: ' + (await said()).replace(/\s+/g, ' '));
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    ok(await evaluate("(()=>{const p=document.querySelector('.md-panel');return p.scrollWidth<=p.clientWidth+1 && document.querySelectorAll('.md-handle:not([hidden])').length===5})()"), 'in a narrow window everything still fits');
    await shot('drag-760');
    ok(fx.exceptions.length === 0, 'the page had no error ' + JSON.stringify(fx.exceptions).slice(0, 300));
  } catch (error) { suite.fail(error.stack || error.message); }
  finally { if (fx) await fx.close(); }
  suite.done({ exit: true });
})();
