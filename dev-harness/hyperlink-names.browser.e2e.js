'use strict';
// The page of works in a real browser (3.5): names in the list, in the open work and in the card of the conversation, a name changed
// by pressing it, the name of a saved file, work in progress and failures above the works, and pictures that are drawn once.
// What the server says about all that is hyperlink-work-names.e2e.js, the rules of the page are unit/work-names-page.test.js.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { sampleWork, installPage, id } = require('./lib/hyperlink-page-fixture');
const { viewFile } = require('./lib/motion-stage-fixture');
const suite = createRunner('HYPERLINK NAMES BROWSER'), { ok } = suite, q = JSON.stringify;

(async () => {
  const work = await sampleWork(), { library, motionRun } = work, [first, second] = library, away = id('no longer there');
  // Only a motion of some size gets a small picture, so these viewer files are made longer with blanks.
  for (const [n, row] of [first, second].entries()) row.view = { ref: `rlink:${id('view' + n)}:1`, frames: 60, fps: 30, ...work.put(Buffer.from(JSON.stringify(await viewFile({ frames: 60, sha256: row.sha256, x: n, speed: n ? .4 : undefined })) + ' '.repeat(24000)), 'application/json') };
  const glb = work.put(Buffer.from('glTF invented'), 'application/octet-stream');
  Object.assign(first, { work: { name: '挥手', by: 'model', change: '手举得更高', from: { ref: second.ref, name: '走路' } }, glb: { ref: `rlink:${motionRun}:7`, ...glb } });
  Object.assign(second, { work: { name: '走路', by: 'said', said: '帮我的小游戏做一套动作。先来一个走路' } });
  work.voices[0].work = { name: '???' };
  let fx, sid;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-hl-names-', width: 1440, height: 900, config: { newLook: false, permissionMode: 'default', uiMode: 'pro', stewardEnabledV1: false, locale: 'zh-CN' }, prepare: async f => {
      process.env.RUYI_HOME = f.home; process.env.WIN_CLAUDE_WORKBENCH_HOME = f.home;
      const s = loadServerInternals(['createSession', 'saveSession']), session = await s.createSession({ title: '小游戏的动作', cwd: f.work }); sid = session.id;
      session.turnSeq = 1;
      session.messages.push({ role: 'user', content: '来一个挥手和一个后空翻', turnSeq: 1 }, { role: 'assistant', content: '挥手好了。', turnSeq: 1, turnSummary: { turnSeq: 1, filesChanged: [], commands: 0, artifacts: [], irreversible: [],
        works: [{ run: motionRun, component: 'motion', title: 'kimodo_generate', state: 'running' }, { run: away, component: 'motion', title: 'kimodo_generate', state: 'failed' }] } });
      await s.saveSession(session);
    } });
    const { evaluate } = fx, wait = (expression, tries = 300) => fx.waitForEval(expression, tries);
    const click = selector => evaluate(`(()=>{const n=document.querySelector(${q(selector)});if(!n)throw Error('missing '+${q(selector)});n.click();return 1})()`);
    const shot = async name => { const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE; if (dir && path.isAbsolute(dir)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot()); } };
    const text = selector => evaluate(`document.querySelector(${q(selector)})?.innerText.replace(/\\s+/g,' ').trim()`);
    await wait('!!state?.currentSession?.id', 100);
    await evaluate("(state.currentSession.id,document.querySelector('.turn-works')?.remove(),1)");   // the card of before the answers were invented
    await installPage(evaluate, work);
    await evaluate(`(()=>{
      hl.works=[{run:${q(motionRun)},jobId:'j1',profile:'motion',operation:'kimodo_generate',state:'done',work:${q(first.work)},main:{ref:${q(first.ref)},sha256:${q(first.sha256)},type:'motion.clip',kind:'model',bytes:${first.bytes}}},
        {run:${q(away)},jobId:'j2',profile:'motion',operation:'kimodo_generate',state:'failed',cause:{code:'gpu_memory',value:1843,limit:2560,unit:'MiB'},work:{name:'后空翻',said:'来一个挥手和一个后空翻'}}];
      hl.making=[{run:'${id('going')}',jobId:'j3',profile:'motion',operation:'kimodo_generate',state:'running',kind:'running',progress:.46,updated:1,work:{name:'握手'}}];
      hl.making.push({...hl.making[0],run:'${id('part')}',jobId:'j5',work:{name:'转身'}});
      hl.failed=[{...hl.works[1],updated:1},{run:'${id('odd')}',jobId:'j4',profile:'motion',operation:'kimodo_generate',state:'failed',updated:1,work:{name:'爬梯子'}}];
      window.saved=[];const make=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){ if(this.download) saved.push(this.download); else make.call(this); };return 1})()`);

    // ---- the card in the conversation -----------------------------------------------------------------------------------
    await evaluate(`(async()=>{const {worksList}=await import('/js/turn-works.js'),{workbenchThread}=await import('/js/hyperlink-open.js');const box=document.createElement('div');box.id='card';box.className='turn-summary';
      box.append(worksList([{run:${q(motionRun)},component:'motion',title:'kimodo_generate',state:'running'},{run:${q(away)},component:'motion',title:'kimodo_generate',state:'failed'}],{thread:workbenchThread}));document.querySelector('.messages').append(box);box.scrollIntoView();return 1})()`);
    ok(await wait("document.querySelector('#card .turn-work-name')?.textContent==='挥手'"), 'the card calls the work by its name');
    ok(await wait("document.querySelector('#card .turn-work-thumb img')?.naturalWidth===192"), 'and carries its small picture, drawn here for the first time');
    const card = await text('#card');
    ok(card.includes('手举得更高') && card.includes('做好了') && card.includes('后空翻') && card.includes('显存不够：空着 1.8 GB，要用 2.5 GB'), 'with the difference, how it stands now and why the other one failed: ' + card);
    ok(await wait(`hl.calls.some(c=>c.action==='cover' && c.ref===${q(first.ref)})`), 'the workbench keeps the picture');
    await shot('names-card');
    await click('#card .turn-work-again');
    ok(await evaluate("(v=>v.includes('「后空翻」再做一次') && v.includes('来一个挥手和一个后空翻') && v.includes('j2'))(document.querySelector('#promptInput').value)"), '"try again" only writes into the message box');
    await evaluate("(document.querySelector('#promptInput').value='',1)");
    await evaluate(`(async()=>{
      const {worksList}=await import('/js/turn-works.js'), {workbenchThread}=await import('/js/hyperlink-open.js');
      const job={run:'${id('delivery')}',component:'motion',state:'running',profile:'motion',work:{name:'跳跃'}}, host=document.createElement('div');
      host.id='delivery-check';document.querySelector('#card').append(host);
      hl.works.push(job);
      hl.delivery=now=>{host.replaceChildren(worksList([{...job}],{now,thread:workbenchThread}));host.scrollIntoView();return host.firstChild.firstChild.dataset.state};
      return hl.delivery(false);
    })()`);
    ok(await wait("document.querySelector('#delivery-check .turn-work-name')?.textContent==='跳跃'"), 'the running job has been looked up');
    ok(await evaluate("(hl.works.at(-1).state='done',hl.delivery(true))") === 'done' && await wait("document.querySelector('#delivery-check .turn-work-name')?.textContent==='跳跃'"), 'fresh delivery shows completion immediately and checks the cached row again');
    await evaluate(`(()=>{
      const job=hl.works.at(-1);
      Object.assign(job,{state:'partial',main:{ref:'rlink:'+job.run+':0'},limited:true});
      hl.hold=new Promise(resolve=>hl.releaseLookup=resolve);
      hl.calls.length=0;
      return hl.delivery(true);
    })()`);
    ok(await wait("hl.calls.some(c=>c.action==='works' && c.runs.includes(hl.works.at(-1).run))"), 'the next status lookup is pending');
    await evaluate(`(()=>{
      const job=hl.works.at(-1);
      dispatchEvent(new CustomEvent('ruyi:work-named',{detail:{sessionId:state.currentSession.id,run:job.run,ref:job.main.ref,work:{name:'起跳'}}}));
      hl.releaseLookup(); delete hl.hold; return 1;
    })()`);
    ok(await wait("document.querySelector('#delivery-check .turn-work-name')?.textContent==='起跳' && document.querySelector('#delivery-check .turn-work-state')?.textContent==='做好了一部分'"), 'a pending answer brings the partial status and keeps the newer name');
    await evaluate("(hl.works.at(-1).state='invalid',delete hl.works.at(-1).main,hl.delivery(true))");
    ok(await wait("document.querySelector('#delivery-check .turn-work-name')?.textContent==='跳跃' && document.querySelector('#delivery-check .turn-work-state')?.textContent==='无法核实结果'"), 'an invalid report alone gives a neutral explanation');
    await evaluate("(document.querySelector('#delivery-check').remove(),hl.works.pop(),1)");

    // ---- the page of works -----------------------------------------------------------------------------------------------
    await evaluate('(hl.calls.length=hl.reads.length=0,1)');
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-look .ms')"), 'the page opens');
    const entries = await evaluate("[...document.querySelectorAll('.hl-entry .hl-words')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())");
    ok(entries[0].startsWith('挥手') && entries[0].includes('手举得更高') && entries[1].startsWith('走路') && entries[1].includes('先来一个走路') && !entries.join().includes('候选'), 'every entry has a name and what is different, or what was said: ' + q(entries));
    ok(await wait("document.querySelectorAll('.hl-entry .hl-drawn img').length===2"), 'and a picture');
    const making = await text('.hl-making');
    ok(making.includes('握手 做了 46%') && making.includes('2 件没做成') && making.includes('后空翻 显存不够') && making.includes('爬梯子 原因这里认不出来'), 'work in progress and failures stand above: ' + making);
    ok(await evaluate("(f=>f[0].querySelector('[data-draft=again]') && f[1].querySelector('[data-draft=why]') && !f[1].querySelector('[data-draft=again]'))([...document.querySelectorAll('.hl-failed-one')])") !== null && await evaluate("document.querySelectorAll('.hl-failed-one [data-draft=again]').length") === 1, '"try again" stands only where it can help');
    await shot('names-window');
    const checkActions = async where => {
      const bounds = await evaluate(`(()=>{
        const get=s=>document.querySelector(s), rect=n=>n.getBoundingClientRect();
        const pane=get('.hl-pane'), view=rect(get('.hl-look .ms-view')), main=get('.hl-pane [data-download=master]');
        const buttons=[...get('.hl-pickbar').querySelectorAll('button'),...main.parentElement.querySelectorAll('button')].map(rect);
        return {width:innerWidth,height:innerHeight,scroll:pane.scrollTop,stage:view.height,top:view.top,start:rect(pane).top,
          bottom:Math.max(...buttons.map(b=>b.bottom)),end:Math.min(rect(pane).bottom,rect(get('.hl-dialog .modal-foot')).top,innerHeight),
          shown:buttons.every(b=>b.height>0 && b.top>=view.bottom && b.left>=rect(pane).left && b.right<=rect(pane).right+1)};
      })()`);
      ok(bounds.width===1440 && bounds.height===900 && bounds.scroll===0 && bounds.stage>=180 && bounds.top>=bounds.start &&
        bounds.shown && bounds.bottom<=bounds.end+1, 'the stage and every action fit above the footer ' + where + ' ' + q(bounds));
    };
    await checkActions('with running and failed jobs');
    ok(await evaluate(`(()=>{
      const [a,b]=[...document.querySelectorAll('.hl-entry')].map(n=>n.getBoundingClientRect());
      const picture=document.querySelector('.hl-entry .hl-thumb img').getBoundingClientRect();
      return picture.width>=96 && picture.height>=72 && b.top-a.top<=80;
    })()`), 'the larger pictures keep two ordinary rows within the same space');
    await fx.resize(375, 812);
    ok(await evaluate(`(()=>{
      const box=document.querySelector('.hl-making'), toggle=box.querySelector('.hl-making-toggle');
      return toggle.innerText.trim()==='2 件在做 · 2 件没做成' && toggle.getBoundingClientRect().height>=32 &&
        box.getBoundingClientRect().height<=44 && !box.querySelector('.hl-making-one').getClientRects().length;
    })()`), 'at 375 the counts fit on one line');
    await click('.hl-making-toggle');
    ok(await evaluate(`['.hl-making-one','.hl-failed-one'].every(s=>document.querySelector(s).getBoundingClientRect().height>0)`), 'the counts unfold both kinds of jobs');
    await click('.hl-making-toggle');
    const strip = await evaluate(`(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect(), content=document.querySelector('.hl-content');
      const before=rect('.hl-list'), viewport=rect('.hl-content');
      content.scrollTop+=rect('.hl-pane').top-viewport.top;
      const after=rect('.hl-list'), work=rect('.hl-pane'), view=rect('.hl-look .ms-view');
      content.scrollTop=0;
      return {start:viewport.top,before:before.bottom,after:after.bottom,work:work.top,space:viewport.bottom-work.top,stage:view.height};
    })()`);
    ok(strip.before>strip.start && strip.after<=strip.start+1 && Math.abs(strip.work-strip.start)<=1 && strip.space>500 && strip.stage>=230,
      'at 375 × 812 the strip scrolls away with the work ' + q(strip));
    await fx.resize(1440, 900);
    await evaluate(`(window.stage=document.querySelector('.hl-look .ms'),hl.works.push(...hl.making.map((job,i)=>({...job,state:i?'partial':'done',main:{ref:'rlink:'+job.run+':0'}}))),hl.making=[],1)`);
    ok(await wait("/握手 做好了/.test(document.querySelector('.hl-making').innerText.replace(/\\s+/g,' '))", 250) && await evaluate("document.querySelector('.hl-look .ms')===window.stage"), 'when it is done this line says so, and the open work is not touched');
    ok(await evaluate(`document.querySelector('.hl-making-one[data-run="${id('part')}"] [role=status]')?.textContent==='做好了一部分' && !!document.querySelector('.hl-making-one[data-run="${id('part')}"] button')`), 'a partial delivery is labelled and can be opened');
    await click(`.hl-failed-one[data-run="${id('odd')}"] .hl-seen`);
    ok(await wait("document.querySelectorAll('.hl-failed-one').length===1 && document.querySelector('.hl-making').innerText.includes('1 件没做成')"), 'a failure that was seen goes');

    // ---- the open work ------------------------------------------------------------------------------------------------------
    ok((await text('.hl-head')).includes('手举得更高') && (await text('.hl-head [data-go=source]')) === '从「走路」改来', 'the open work says what is different and what it was made from');
    await evaluate("(f=>{f.value='Dance';f.dispatchEvent(new Event('input',{bubbles:true}));return 1})(document.querySelector('.hl-catalog [name=tags]'))");
    await click('.hl-name-press');
    await evaluate("(f=>{f.value='招手: 你好?';f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})(document.querySelector('.hl-name-field'))");
    ok(await wait("document.querySelector('.hl-name-press')?.textContent==='招手: 你好?' && document.querySelector('.hl-entry strong').textContent==='招手: 你好?' && document.activeElement.className==='hl-name-press'"), 'pressing the name changes it, here and in the list, and the focus stays');
    ok(await evaluate("(c=>c.track==='library' && c.work.name==='招手: 你好?' && c.catalog===undefined)(hl.calls.findLast(c=>c.action==='select'))"), 'also in a thread that asks before every step: it is only a label');
    ok(await evaluate("document.querySelector('#card .turn-work-name').textContent==='招手: 你好?'"), 'the card in the conversation below follows');
    await click('.hl-catalog button');
    ok(await wait("hl.library[0].catalog.tags[0]==='Dance' && hl.library[0].catalog.revision===2 && document.querySelector('.hl-catalog [name=tags]')?.disabled===false"), 'tags entered before renaming save at the new revision');
    await click('[data-download=glb]');
    ok(await wait("saved.length===1") && await evaluate("saved[0]") === '招手 你好.glb', 'a saved file goes by the name, without what Windows forbids: ' + await evaluate('saved[0]'));
    await click('[data-download=master]');
    ok(await wait("saved.length===2") && await evaluate("saved[1]") === '招手 你好.npz', 'the motion file as well');
    await evaluate("(hl.library[0].catalog.tags=['Approved'],hl.library[0].catalog.revision++,1)");
    await click('.hl-name-press');
    await evaluate("(f=>{f.value='挥挥手';f.blur();return 1})(document.querySelector('.hl-name-field'))");
    ok(await wait("document.querySelector('.hl-catalog input[name=tags]')?.value==='Approved' && document.querySelector('.hl-name-press')?.textContent==='招手: 你好?'"), 'a rename conflict restores the saved tags in the open form');
    await click('.hl-head [data-go=source]');
    ok(await wait("document.querySelector('.hl-name-press')?.textContent==='走路'"), 'the source opens from there');
    await evaluate("(f=>{f.value='小游戏';f.closest('form').requestSubmit();return 1})(document.querySelector('.hl-search input[type=search]'))");
    ok(await wait("document.querySelectorAll('.hl-entry').length===1 && document.querySelector('.hl-entry strong').textContent==='走路'") && await evaluate("(c=>c.query==='小游戏' && c.titles.kimodo_generate==='动作生成' && c.titles.image==='图片')(hl.calls.findLast(c=>c.action==='library'))"), 'the search is asked for words of the person, and learns what the page calls each kind');
    ok(await evaluate("!document.querySelector('.hl-making')"), 'a search shows what it found and nothing else');
    if (!await wait("!!document.querySelector('.hl-look .ms')")) throw Error('missing stage in search results');
    await checkActions('in search results');
    await evaluate("(f=>{f.value='飞越山谷';f.form.requestSubmit();return 1})(document.querySelector('.hl-search input[type=search]'))");
    ok(await wait("document.querySelector('.hl-empty h4')?.textContent==='没找到“飞越山谷”'") && await text('.hl-empty button')==='清掉', 'an empty search names the words');
    await click('.hl-empty button');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !document.querySelector('.hl-search input[type=search]').value"), 'clearing the words restores both works');

    await evaluate(`(hl.voiceMaking=[{run:${q(work.voiceRun)},profile:'my-voice',state:'running',progress:.32}],1)`);
    await click('.hl-shelves [data-module=my-voice]');
    ok(await wait("document.querySelector('.hl-making')?.textContent.includes('32%')"), 'a voice job is in progress');
    await evaluate('(hl.voiceMaking=[],1)');
    ok(await wait("document.querySelector('.hl-making')?.textContent.includes('做好了')"), 'the voice job has finished');
    await click('.hl-making-one button');
    ok(await wait(`hl.calls.some(c=>c.action==='library' && c.run===${q(work.voiceRun)} && c.profile==='my-voice') && !!document.querySelector('.hl-audio')`), 'the completed job opens its voice library');
    await click('[data-download=file]');
    ok(await wait(`saved[2]==='Ruyi-${work.voiceRun.slice(0,8)}.wav'`), 'a title made of question marks keeps a usable download name');

    // ---- several names in a row: type, then press the next work with the mouse ------------------------------------------------------
    await click('.hl-dialog .modal-head button');
    await evaluate("(hl.naming=350,1)");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===2 && !!document.querySelector('.hl-name-press')"), 'the page opens again');
    // '@1' is the second entry of the list, anything else a selector.
    const press = async what => {
      const { x, y } = await evaluate(`(n=>{const r=n.getBoundingClientRect();return {x:r.x+Math.min(r.width/2,60),y:r.y+r.height/2}})(${what[0] === '@' ? `document.querySelectorAll('.hl-entry')[${what.slice(1)}]` : `document.querySelector(${q(what)})`})`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    };
    const titles = () => evaluate("[...document.querySelectorAll('.hl-entry strong')].map(n=>n.textContent)");
    for (const [here, next, name] of [[0, 1, '招手'], [1, 0, '招手']]) {
      await press('@' + here); await wait(`document.querySelectorAll('.hl-entry')[${here}].getAttribute('aria-pressed')==='true' && !!document.querySelector('.hl-name-press')`);
      await press('.hl-name-press'); await wait("!!document.querySelector('.hl-name-field')");
      await fx.cdp.send('Input.insertText', { text: name });
      await press('@' + next);
      ok(await wait(`document.querySelectorAll('.hl-entry')[${next}].getAttribute('aria-pressed')==='true'`), 'the next work is open');
    }
    ok(await wait("[...document.querySelectorAll('.hl-entry strong')].map(n=>n.textContent).join()==='招手,招手 2'"), 'both names stand in the list, the second one with its number: ' + q(await titles()));
    ok(await wait("/改好了，现在叫「招手 2」/.test(document.querySelector('.hl-footer').textContent)"), 'and the page says so');
    await press('@0'); await wait("document.querySelector('.hl-name-press')?.textContent==='招手'");
    await press('.hl-name-press'); await wait("!!document.querySelector('.hl-name-field')"); await fx.cdp.send('Input.insertText', { text: '🏃‍♀️戊戊' }); await press('@1');
    ok(await wait("[...document.querySelectorAll('.hl-entry strong')].map(n=>n.textContent).join()==='🏃‍♀️戊戊,招手' && document.querySelector('.hl-name-press')?.textContent==='招手'"), 'the number of the other one goes, in the list and in the open work, and an emoji stays whole: ' + q(await titles()));
    await press('.hl-name-press'); await wait("!!document.querySelector('.hl-name-field')"); await fx.cdp.send('Input.insertText', { text: '再见' });
    await press('.hl-dialog .modal-head button');
    ok(await wait("!document.querySelector('.hl-dialog') && hl.library[1].work.name==='再见'"), 'a name is also kept when the window is closed right away');
    await evaluate("(hl.naming=0,1)");

    // ---- without the engine --------------------------------------------------------------------------------------------------------
    await evaluate(`(hl.gone=true,hl.keptCovers=hl.covers,hl.covers={},1)`);
    await evaluate(`(hl.library.forEach((row,i)=>{ row.sha256=i?row.sha256:'${'f'.repeat(64)}'; }),1)`);
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelector('.hl-pane')?.innerText.includes('没有存下小图。装回动作引擎')") && await evaluate("!document.querySelector('.hl-left-cover') && !document.querySelector('.hl-pane').innerText.includes('只有这张小图')"), 'a work that was never drawn: the page says that there is no picture');
    await press('@1');
    ok(await wait("!!document.querySelector('.hl-left-cover') && document.querySelector('.hl-pane').innerText.includes('只有这张小图')"), 'and shows the picture of the other one');
    await evaluate(`(hl.library[0].sha256=${q(first.sha256)},hl.covers=hl.keptCovers,delete hl.gone,1)`);

    // ---- the kept pictures, and a narrow window ----------------------------------------------------------------------------
    await click('.hl-dialog .modal-head button');
    await evaluate("(hl.calls.length=hl.reads.length=0,hl.broken=true,1)");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry .hl-drawn img').length===2"), 'the next time the pictures are there although no file can be read');
    await fx.resize(420, 900);
    await sleep(300);
    ok(await evaluate("document.documentElement.scrollWidth<=420 && (d=>d.scrollWidth<=d.clientWidth+1)(document.querySelector('.hl-making'))"), 'and it fits 420');
    await shot('names-narrow');
    await click('.hl-dialog .modal-head button');
    await evaluate(`(async()=>{
      hl.broken=false; hl.failed=[]; hl.making=[];
      const [a,b]=hl.library, c={...a,ref:'rlink:'+a.run+':3',candidate:3,catalog:{...a.catalog}};
      hl.library.push(c);
      b.work={name:'Wave',said:'Wave hello'};
      a.work={name:'Wave',from:{ref:b.ref},change:'Higher'};
      c.work={name:'Wave',from:{ref:a.ref},change:'Slower'};
      hl.series=[b,a,c].map(({ref,sha256,work,type},i)=>({ref,sha256,type,profile:'motion',thread:'one',here:true,work,at:i+1,edits:[],filing:'initial'}));
      await (await import('/js/i18n.js')).setLocale('en-US');
      return 1;
    })()`);
    const fits = () => evaluate(`[...document.querySelectorAll('.hl-dialog,.hl-collection,.hl-work-body,.hl-column,.hl-work-top,.hl-story,.hl-wall,.hl-version')].every(n=>n.scrollWidth<=n.clientWidth+1)`);
    for (const [width,next,theme] of [[375,false,'dark'],[420,true,'light'],[1024,false,'light'],[1440,true,'dark']]) {
      await fx.resize(width,900);
      await evaluate(`(async()=>{(await import('/js/look.js')).applyLook(${next});document.documentElement.dataset.theme='${theme}';return 1})()`);
      await click('#hyperlinkProjectBtn');
      if (!await wait("document.querySelectorAll('.hl-card').length===1 && !!document.querySelector('[data-edition=unfold]')")) throw Error('missing version group');
      await click('[data-edition=unfold]');
      ok(await wait("document.querySelectorAll('.hl-unfold [data-version]').length===3") && await fits(), 'one work unfolds at ' + width);
      await click('.hl-unfold [data-version="2"]');
      if (!await wait("!!document.querySelector('.hl-story [aria-current=true][data-version=\"2\"]')")) throw Error('missing second version');
      if (!await wait("!!document.querySelector('.hl-look .ms-view')")) throw Error('missing version player');
      if (width===1440) await checkActions('beside the version history');
      if (width<=420) ok(await evaluate(`(()=>{
        const content=document.querySelector('.hl-content'), take=document.querySelector('.hl-take'), main=take.querySelector('[data-download=master]');
        content.scrollTop+=main.getBoundingClientRect().bottom-content.getBoundingClientRect().bottom;
        const r=main.getBoundingClientRect(), bounds=content.getBoundingClientRect();
        content.scrollTop=0;
        return r.top>=bounds.top && r.bottom<=bounds.bottom+1;
      })()`), 'the grouped work scrolls to the download at ' + width);
      await evaluate(`(document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'1',bubbles:true})),1)`);
      ok(await wait("document.querySelector('.hl-story [aria-current=true]')?.dataset.version==='1'") && await fits(), 'number opens its version at ' + width);
      await click('[data-edition=compare]');
      ok(await wait("document.querySelectorAll('.hl-column').length===3 && !!document.querySelector('.ms-three.ms-split') && !!document.querySelector('.hl-column [data-edition=use]')") && await fits(), 'three motion views share the player at ' + width);
      ok(await evaluate("!document.querySelector('.ms-three [data-layout=over]')"), 'the two-way overlay cannot hide the middle version');
      await click('.hl-unfold [data-version="2"]');
      ok(await wait("document.querySelectorAll('.hl-column').length===2 && !!document.querySelector('.ms-split [data-layout=over]') && !!document.querySelector('.hl-column [data-edition=use]')"), 'removing one version offers the overlay');
      if (width!==1440) await click('.hl-dialog .modal-head button');
    }
    await click('.hl-column [data-edition=use]');
    ok(await wait("!!document.querySelector('.hl-work-top [data-edition=clear]')"), 'a choice survives a fresh library read');
    await click('[data-edition=back]');
    if (!await wait("!!document.querySelector('.hl-card')")) throw Error('missing cover');
    await click('[data-edition=only]');
    ok(await wait("document.querySelector('.hl-card')?.innerText.includes('Chosen')"), 'the cover stays with the chosen version');
    await click('.hl-card');
    if (!await wait("!!document.querySelector('[data-edition=split]')")) throw Error('missing split');
    await click('[data-edition=split]');
    ok(await wait("!!document.querySelector('.hl-filing select') && document.querySelector('.hl-work-top').innerText.includes('#2')"), 'splitting assigns a new number');
    await evaluate(`(s=>{s.selectedIndex=1;s.onchange();return 1})(document.querySelector('.hl-filing select'))`);
    await click('[data-edition=join]');
    ok(await wait("document.querySelectorAll('.hl-story [data-version]').length===3 && document.querySelector('.hl-work-top').innerText.includes('#1')"), 'joining restores one story');
    await click('[data-download=master]');
    ok(await wait("saved.includes('Wave-v4.npz') && document.querySelector('.hl-story')?.innerText.includes('Wave-v4.npz')"), 'the download keeps its version number and is recorded');
    ok(await evaluate("!/\\[(?:hl|works)\\./.test(document.body.innerText)"), 'no text is missing');
  } catch (error) { suite.fail(error.stack || error.message); }
  finally { if (fx) await fx.close(); suite.done({ exit: true }); }
})();
