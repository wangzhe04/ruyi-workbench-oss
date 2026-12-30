'use strict';
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { openNextLookPage, en, zh } = require('./lib/next-look-page');
const { sampleWork, installPage, id } = require('./lib/hyperlink-page-fixture');
const { viewFile } = require('./lib/motion-stage-fixture');
const suite = createRunner('NEXT LOOK WORKS BROWSER'), { ok } = suite, q = JSON.stringify;

function measure() {
  const box = node => node.getBoundingClientRect();
  const pane = box(document.getElementById('toolPane'));
  const cards = [...document.querySelectorAll('.look-work-card')].map(box);
  const labels = [...document.querySelectorAll('.look-works button, .look-work-count, .look-work-name strong, .look-work-line:not([hidden])')];
  const wrong = labels.filter(node => {
    const r = box(node);
    return node.tagName === 'BUTTON' && (r.width < 32 || r.height < 32 || r.left < pane.left || r.right > pane.right ||
      !(node.getAttribute('aria-label') || node.innerText.trim()));
  }).map(node => node.className);
  const colours = labels.map(node => {
    let parent = node;
    while (parent.parentElement && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent = parent.parentElement;
    return [getComputedStyle(node).color,getComputedStyle(parent).backgroundColor];
  });
  return { width: pane.width, wrong, colours, columns: cards.filter(card => card.top === cards[0].top).length,
    clear: innerWidth >= 1120 || pane.bottom <= box(document.querySelector('.composer-box')).top };
}

(async () => {
  let fx;
  try {
    const requests = [], page = await openNextLookPage({ ok, prefix: 'ruyi-next-works-', config: { newLook: true }, observeRequest: body => requests.push(body) });
    fx = page.fx;
    const { evaluate } = fx, wait = text => fx.waitForEval(text,100);
    const enter = async selector => { await evaluate('document.querySelector(' + q(selector) + ').focus(),true'); await fx.enter(); };
    const position = () => evaluate("['#threadNameBtn','.chat-pane .composer-box','#messages .message'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.x,b.y,b.width,b.height]}).join()");
    const type = words => evaluate("(()=>{const box=document.getElementById('promptInput');box.value=" + q(words) + ";box.dispatchEvent(new Event('input',{bubbles:true}));box.focus();return true})()");
    const target = () => evaluate("import('/js/composer-drafts.js').then(m=>{const box=document.getElementById('promptInput');return m.draftsOf(box).capture(state.currentSession.id,box.value,[]).work?.ref || ''})");
    await fx.setLens('classic');
    await page.press('独自一条');
    await wait("document.querySelector('#messages .message') && state.currentSession?.id===" + q(page.ids['独自一条']));
    const work = await sampleWork(), [first,second] = work.library;
    first.view = { ref: 'rlink:' + id('view') + ':1', frames: 60, fps: 30,
      ...work.put(Buffer.from(q(await viewFile({ frames: 60, sha256: first.sha256 })) + ' '.repeat(24000)), 'application/json') };
    first.work = { name: '挥手', change: '慢一点' };
    second.work = { name: '挥手', change: '开心一点', from: { ref: first.ref } };
    work.voices[0].work = { name: 'Hello', change: '慢一点' };
    work.voices[1].work = { name: 'Goodbye' };
    const index = [...work.library,...work.voices].map((row,i) => ({ ref: row.ref, sha256: row.sha256, at: i + 1, work: row.work,
      thread: 'here', here: true, profile: row.profile, type: row.type, filing: '1', edits: i ? [] : [{ action: 'use', at: 10 }] }));
    index.push({ ...index[0], here: false, thread: 'other', ref: 'rlink:' + id('elsewhere') + ':0' });
    await installPage(evaluate,work);
    await evaluate('hl.series=' + q(index) + ';hl.making=' + q([{ profile: 'motion', run: id('running'), jobId: 'job-7', kind: 'running', state: 'running', progress: .46, canStop: true, work: { name: '握手' } }]) +
      ';hl.failed=' + q([{ profile: 'motion', run: id('failed'), jobId: 'job-8', state: 'failed', able: true, cause: { code: 'gpu_memory' }, work: { name: '后空翻' } }]) + ';true');
    const grid = "document.querySelectorAll('.look-work-card').length===3";
    const fits = "['.look-works','.composer-box'].every(s=>{const node=document.querySelector(s),box=node.getBoundingClientRect();return box.left>=0 && box.right<=innerWidth && node.scrollWidth<=node.clientWidth+1})";
    for (const [locale,words] of [['zh-CN',zh],['en-US',en]]) {
      await evaluate("import('/js/i18n.js').then(m=>m.setLocale(" + q(locale) + ")).then(()=>true)");
      for (const theme of ['light','dark']) for (const width of [1440,1180,900,375]) {
        const tag = [locale,theme,width].join(' ');
        await evaluate('document.documentElement.dataset.theme=' + q(theme));
        await fx.resize(width,width === 375 ? 812 : 900);
        const before = await position();
        await enter('#lookResultBtn');
        ok(await wait(grid),tag + ' only this thread, one button per work');
        const view = await evaluate('(' + measure + ')()');
        const min = Math.min(...view.colours.map(([fg,bg]) => contrast(fg,bg,{},bg)));
        ok(view.clear && view.columns === 3 && !view.wrong.length && min >= 4.5 && (width !== 1440 || view.width === 392),
          tag + ' three across, readable and reachable ' + q({ ...view, colours: min }));
        ok(await evaluate("document.querySelector('.look-work-chosen').innerText.includes(" + q(words['hl.versions.chosen']) +
          ") && document.querySelector('.look-work-grid > :last-child').innerText.includes('46%') && document.querySelector('.look-work-failed').innerText.includes(" +
          q(words['hl.making.again']) + ")"), tag + ' chosen, progress and retry');
        if (width >= 1120) ok(await position() === before,tag + ' conversation stays put');
        if ((width === 1440 && theme === 'light') || (width === 375 && theme === 'dark')) {
          ok(await evaluate("document.querySelector('.look-work-job progress')?.value===.46"), tag + ' job progress uses the reported fraction');
          await enter('.look-shelf-expand');
          ok(await wait("document.activeElement.matches('.look-shelf-overlay .look-shelf-query') && document.querySelectorAll('.look-works').length===1 && " + fits),
            tag + ' the gallery uses the same shelf and focuses search');
          await fx.key('ArrowDown',{ keyCode:40 });
          await fx.key('ArrowRight',{ keyCode:39 });
          ok(await evaluate("document.activeElement.dataset.number==='2'"), tag + ' arrow keys select a work without opening it');
          await fx.key('/',{ keyCode:191 });
          await fx.cdp.send('Input.insertText',{ text:'#1' });
          ok(await wait("document.activeElement.matches('.look-shelf-query') && document.querySelectorAll('.look-work-card').length===1 && document.querySelector('.look-work-card').dataset.number==='1'"),
            tag + ' slash returns to search and work numbers stay fixed');
          await fx.escape();
          ok(await wait(grid + " && !!document.querySelector('.look-shelf-overlay')"),tag + ' first Escape clears the query');
          await fx.escape();
          ok(await wait("!document.querySelector('.look-shelf-overlay') && document.activeElement.matches('.look-shelf-expand') && " + fits),
            tag + ' second Escape restores the sidebar and keyboard focus');
          await enter('.look-shelf-expand');
          await wait("document.activeElement.matches('.look-shelf-overlay .look-shelf-query')");
          await fx.cdp.send('Input.insertText',{ text:'#1' });
          await fx.enter();
          ok(await wait("document.activeElement.matches('.look-work-back') && !document.querySelector('.look-shelf-overlay') && document.querySelector('.look-work-card[aria-current]')?.dataset.ref===" + q(first.ref)),
            tag + ' Enter on one match opens the exact chosen version');
          await fx.escape();
          ok(await wait("document.activeElement.dataset.number==='1' && document.querySelector('.look-shelf-query').value==='#1'"),tag + ' Back restores the filtered shelf');
          await evaluate("document.querySelector('.look-shelf-query').focus(),true");
          await fx.escape();
          ok(await wait(grid),tag + ' clearing the filter restores all covers');
        }
        if (width === 1440 && locale === 'zh-CN' && theme === 'light') {
          await fx.resize(1496,900);
          ok(await evaluate("document.getElementById('toolPane').getBoundingClientRect().width===420"),'full shelf beside the centered conversation');
          await fx.resize(width,900);
          ok(await wait("document.querySelector('.look-work-face img')?.naturalWidth>0 && !document.querySelector('.look-works canvas')"),'static poster');
          ok(await wait("document.querySelectorAll('.look-work-wave').length===2"),'short audio has waveforms without starting playback');
          const choose = value => evaluate("(()=>{const list=document.querySelector('.look-work-filter');list.value=" + q(value) + ";list.dispatchEvent(new Event('change'));return true})()");
          await choose('chosen');
          ok(await wait("document.querySelectorAll('.look-work-card').length===1 && !!document.querySelector('.look-work-chosen')"),'chosen works only');
          await choose('all');
          ok(await wait(grid),'all works again');
          // A Windows server has animation switched off, and then nothing moves on focus. run-all gives its switch only to tests that name the browser themselves.
          await fx.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
          await evaluate("document.querySelector('.look-work-card').focus(),true");
          ok(await wait("document.querySelectorAll('.look-work-motion .ms-view > canvas').length===1 && document.querySelectorAll('.look-work-motion .ms-track > canvas').length===1"),'one moving thumbnail on focus');
          await enter('.look-work-job button + button');
          ok(await evaluate("document.getElementById('promptInput').value.includes('job-7')"),'stop request names just this job');
          await type('');
          await enter('.look-work-failed button + button');
          ok(await evaluate("document.getElementById('promptInput').value.includes('job-8')"),'retry prepares a draft');
          await type('');
        }
        await enter('.look-work-card');
        ok(await wait("document.activeElement.matches('.look-work-back') && document.querySelector('.look-work-line:not([hidden])')?.innerText.includes('挥手') && document.querySelectorAll('.look-work-player .ms-view > canvas').length===1 && document.querySelectorAll('.look-work-player .ms-track > canvas').length===1"),tag + ' player, focus and reference');
        if (width === 375) await enter('.look-work-line button:last-child');
        await enter('.look-work-card:last-child');
        ok(await wait("document.querySelector('.look-work-line')?.innerText.includes('2') && document.querySelector('.look-work-take [data-download]') && document.querySelector('.look-work-player .ms-play')"),tag + ' second version and download');
        if (width === 375) {
          ok(await target() === second.ref,tag + ' changing versions restores a reference removed from an empty box');
          if (await evaluate("document.querySelector('.look-work-player .ms-play').getAttribute('aria-label')===" + q(words['hl.stage.pause']))) await enter('.look-work-player .ms-play');
          ok(await wait("document.querySelectorAll('.look-work-joint').length>=2"),tag + ' paused motion has joint handles');
          await evaluate("(()=>{const joint=document.querySelector('.look-work-joint');joint.focus();joint.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));return true})()");
          await fx.enter();
          ok(await evaluate("document.activeElement.id==='promptInput' && document.activeElement.value.includes('5') && document.querySelector('.look-work-line')?.innerText.includes('2')"),tag + ' a draft for the paused version');
          const edit = await evaluate("document.getElementById('promptInput').value");
          await type(edit + ' Match the speed of work 2.');
          ok(await target() === second.ref,tag + ' comparing speeds keeps the edited frame on its version');
          await type(edit);
          await enter('.look-work-card:first-child');
          await wait("document.querySelector('.look-work-player .ms-play')");
          if (await evaluate("document.querySelector('.look-work-player .ms-play').getAttribute('aria-label')===" + q(words['hl.stage.pause']))) await enter('.look-work-player .ms-play');
          await wait("document.querySelectorAll('.look-work-joint').length>=2");
          await evaluate("(()=>{const joint=document.querySelectorAll('.look-work-joint')[1];joint.focus();joint.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));return true})()");
          await fx.enter();
          ok(await target() === second.ref && await evaluate("document.getElementById('promptInput').value") === edit,tag + ' another version cannot absorb or extend a frame edit');
          await enter('.look-work-back');
          await enter('.look-work-job button + button');
          ok(await target() === second.ref && await evaluate("document.getElementById('promptInput').value") === edit &&
            await evaluate("document.getElementById('toastTray').textContent.includes(" + q(words['look.work.finishEdit']) + ")"),tag + ' a stop request leaves the frame edit intact and explains why');
          await type('');
          await enter('.look-work-card');
          await enter('.look-work-card:last-child');
          await wait("document.querySelector('.look-work-player .ms-play')");
          await enter('.look-work-sections button:last-child');
          ok(await wait("!document.querySelector('.look-work-facts').hidden && document.querySelector('.look-work-facts').innerText.includes('60') && " + fits),tag + ' details fit');
          await enter('.look-work-sections button:first-child');
          ok(await wait("!document.querySelector('.look-work-story').hidden && document.querySelector('.look-work-card[aria-current]').dataset.ref===" + q(second.ref)),tag + ' history keeps the version');
        }
        if (width === 1440 && theme === 'light') {
          await type('Make this one slower');
          ok(await evaluate("document.querySelector('.look-work-line:not([hidden])')?.innerText.includes('挥手')"),'This one keeps the open version');
          await type('');
          await enter('.look-work-tools h3 + button');
          ok(await wait("document.querySelectorAll('.hl-dialog .hl-compare-facts .hl-column').length===2 && !document.querySelector('.look-works canvas')"),'Compare opens both versions');
          await enter('.hl-dialog .modal-head button');
          ok(await wait("document.activeElement.matches('.look-work-tools h3 + button')"),'return to Compare');
          ok(await wait("!!document.querySelector('.look-work-back + .look-work-enlarge + .look-work-drag')"),'loading the player keeps Enlarge in its original position');
          await enter('.look-work-back + button');
          ok(await wait("document.querySelector('.hl-dialog .hl-version[aria-current]')?.dataset.version==='2' && !document.querySelector('.look-works canvas')"),'Enlarge opens this exact version and releases its inline canvas');
          await enter('.hl-dialog .modal-head button');
          ok(await wait("!document.querySelector('.hl-dialog') && document.activeElement.matches('.look-work-back + button.look-work-enlarge') && !!document.querySelector('.look-work-drag')"),'the window returns to Enlarge');
          await type('慢一点的那个再慢一点');
          ok(await wait("document.querySelectorAll('.look-work-line .hl-thumb').length===2"),'several matching versions');
          await enter('.look-work-line button:first-child');
          ok(await evaluate("document.activeElement.id==='promptInput' && !document.querySelector('.look-work-line .hl-thumb')"),'a choice gives focus back');
          await enter('.look-work-line button:last-child');
          ok(await evaluate("document.querySelector('.look-work-line').hidden"),'removable mention');
          await enter('.look-work-back');
          await enter('.look-work-card');
          ok(await target() === '' && await evaluate("document.querySelector('.look-work-line').hidden"),'Back keeps the mention removed');
          await enter('.look-work-card[aria-current]');
          ok(await target() === first.ref && await evaluate("document.querySelector('.look-work-line:not([hidden])')?.innerText.includes('挥手')"),'selecting the version restores the reference');
          await type('');
          await type('让第二个');
          await type('让第二个角色跳起来');
          ok(await target() === first.ref,'an ordinal describing a character keeps the open work');
          await type('');
        }
        await fx.escape();
        ok(await wait(grid + " && document.activeElement.dataset.number==='1'"),tag + ' Escape returns to the work');
        await fx.escape();
        ok(await wait("document.activeElement.id==='lookResultBtn' && !document.querySelector('.look-work-line')") && before === await position(),tag + ' close and restore');
      }
    }
    const extraWorks = ['jump', 'wave', 'walk'].map((label, i) => ({ ...index[0], at: 6 + i, edits: [],
      ref: 'rlink:' + id('extra-' + label) + ':0', sha256: id('pose-' + label, 64), work: { name: label } }));
    await evaluate("hl.beforeGallery=[hl.series,hl.making,hl.failed];hl.series=hl.series.concat(" + q(extraWorks) + ");hl.making=[];hl.failed=[];true");
    await fx.resize(1280,720);
    await enter('#lookResultBtn');
    await wait("document.querySelectorAll('.look-work-card').length===6");
    await enter('.look-shelf-expand');
    ok(await wait("document.activeElement.matches('.look-shelf-query') && !!document.querySelector('.look-shelf-overlay')"), 'the full-size gallery opens on a laptop');
    for (const [width,height] of [[1280,720],[1440,900],[1366,768]]) {
      await fx.resize(width,height);
      const actual = await evaluate(`(()=>{
        const works=document.querySelector('.look-shelf-wide .look-works');
        if(!works)return null;
        const boxes=Array.from(works.querySelectorAll('.look-work-card'),n=>n.getBoundingClientRect());
        return [boxes.filter(r=>r.top===boxes[0].top).length,boxes.filter(r=>r.top===boxes[5].top).length,
          boxes[5].bottom<=works.getBoundingClientRect().bottom+1, boxes[0].width>320, works.scrollWidth<=works.clientWidth+1];
      })()`);
      ok(q(actual)===q([3,3,true,true,true]),'six works fit in two balanced rows at '+width+' × '+height+' '+q(actual));
    }
    await fx.key('ArrowDown',{keyCode:40});
    await fx.key('ArrowDown',{keyCode:40});
    ok(await evaluate("document.activeElement.dataset.number==='4'"),'the keyboard follows the new row width');
    await fx.escape();
    await wait("!document.querySelector('.look-shelf-overlay')");
    await fx.escape();
    await wait("!document.querySelector('.look-works')");
    await evaluate("[hl.series,hl.making,hl.failed]=hl.beforeGallery;true");
    await fx.resize(375,812);
    await evaluate("hl.original=[hl.series,hl.making,hl.failed];hl.series=[];hl.making=[];hl.failed=[];hl.canStartMotion=true;true");
    await enter('#lookResultBtn');
    ok(await wait("document.querySelectorAll('.look-work-examples button').length===4 && " + fits),'empty motion shelf fits on a phone');
    await evaluate("(()=>{const hand=document.querySelector('.look-work-hand');hand.value=hand.max;hand.dispatchEvent(new Event('input'));return true})()");
    await enter('.look-work-start > button');
    ok(await evaluate("document.activeElement.id==='promptInput' && document.activeElement.value===" + q(en['look.work.high'])),'hand pose prepares editable words');
    await type('');
    await evaluate("[hl.series,hl.making,hl.failed]=hl.original;hl.series[2].work.name='VeryLong'.repeat(20);window.dispatchEvent(new Event('focus'));true");
    ok(await wait(grid + " && document.querySelector('[data-number=\"2\"] .look-work-title').textContent.length===48 && " + fits),'refresh on focus shows a long rename without overflow');
    await evaluate("hl.series[2].work.name='Hello';true");
    await fx.escape();
    await wait("!document.querySelector('.look-works')");
    await fx.resize(1440,900);
    await evaluate(`(async()=>{
      const {worksList}=await import('/js/turn-works.js'), {workbenchThread}=await import('/js/hyperlink-open.js');
      const sound=${q(work.voices[0])};
      hl.works=[{run:sound.run,state:'done',main:sound,work:sound.work},{...hl.making[0]}];
      const block=document.createElement('div');
      block.id='sampleWorks'; block.className='turn-summary';
      block.append(worksList(hl.works.map(row=>({run:row.run,state:row.state,component:row.main?'my-voice':'motion'})),{thread:workbenchThread}));
      document.getElementById('messages').append(block);
      block.scrollIntoView({block:'nearest'});
      return true;
    })()`);
    ok(await wait("document.querySelector('#sampleWorks .hl-audio .ms-play') && document.querySelector('#sampleWorks .turn-work[data-state=running]').innerText.includes('46%')"),'conversation rows show a sound player and current progress');
    await enter('#lookResultBtn');
    await wait(grid);
    await enter('.look-work-card');
    await wait("document.querySelector('.look-work-line:not([hidden])')");
    await enter('#sampleWorks .turn-work[data-state=running] .turn-work-open');
    ok(await evaluate("document.getElementById('promptInput').value.includes('job-7') && document.querySelector('.look-work-line').hidden"),'a stop request names the job without referring to the open work');
    await enter('.look-work-back');
    await enter('.look-work-card[data-number="3"]');
    ok(await target() === '','opening another card keeps the job request separate');
    await type('');
    await type('让第二个角色跳起来');
    ok(await target() === work.voices[1].ref,'the character number leaves the third work selected');
    await type('');
    await evaluate("document.getElementById('sampleWorks').remove();true");
    await enter('.look-work-back');
    await wait(grid);
    const send = async text => {
      await type(text);
      await fx.enter();
      return wait("!state.streaming && state.currentSession.messages.some(m=>m.role==='user' && m.content===" + q(text) + ")");
    };
    const last = text => requests.findLast(r => r.messages?.some(m => m.role === 'user' && JSON.stringify(m.content).includes(text)));
    ok(await send('开心的那个再快一点'),'original message in the thread');
    const sent = last('开心的那个再快一点')?.messages || [], note = sent.filter(m => JSON.stringify(m).includes(second.ref));
    ok(note.length === 1 && note[0].role === 'user' && JSON.stringify(note[0]).includes('开心的那个再快一点'),'only the new user row has the record');
    ok(await send('慢一点的那个也快一点'),'the second message has its answer');
    const next = last('慢一点的那个也快一点')?.messages || [];
    ok(note.length && next.some(m => q(m) === q(note[0])) && !q(next.filter(m => m.role === 'user').at(-1)).includes(second.ref),'unchanged previous row, ambiguity sends no guess');
    await enter('.look-work-card[data-number="1"]');
    await enter('.look-work-card:last-child');
    ok(await send('Make this one slower'),'send with the second version open');
    await enter('.look-work-back');
    await enter('.look-work-card[data-number="2"]');
    const editLast = async () => {
      await evaluate("[...document.querySelectorAll('#messages .user .look-more')].at(-1).click(),true");
      await evaluate("[...document.querySelectorAll('.look-answer-menu button')].find(b=>b.textContent===" + q(en['chat.editResend']) + ").click(),true");
    };
    await editLast();
    ok(await evaluate("document.getElementById('promptInput').value==='Make this one slower'") && await target() === second.ref,'Edit restores the original version');
    const edited = 'Make this one slower please';
    ok(await send(edited) && q(last(edited)?.messages.filter(m=>m.role==='user').at(-1))?.includes(second.ref),'the edited message still names that version');
    await editLast();
    ok(await target() === second.ref,'the restored draft starts on the sent version');
    await evaluate("(()=>{const box=document.getElementById('promptInput');box.focus();box.select();return true})()");
    await fx.cdp.send('Input.insertText',{ text:'Work 3, slower' });
    ok(await target() === work.voices[1].ref,'replacing all the restored words releases the original version');
    ok(!fx.exceptions.length,'No browser errors ' + fx.exceptions.slice(0,3).join(' | '));
  } catch (error) { suite.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: suite.failures > 0 }); }
  suite.done({ exit: true });
})();
