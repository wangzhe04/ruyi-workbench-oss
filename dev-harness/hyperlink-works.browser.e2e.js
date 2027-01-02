'use strict';
// Works of a component (motion, voice, video) where the user looks: in the card at the end of a turn, in the delivery card
// and in the steward's column. Each row opens the window of the thread that made the work, whichever thread the workbench
// has open, and a wish from that window lands in the message box of that thread.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { sampleWork, installPage } = require('./lib/hyperlink-page-fixture');
const suite = createRunner('HYPERLINK WORKS BROWSER'), { ok } = suite;

(async () => {
  const work = await sampleWork(), { library, motionRun, voiceRun } = work, later = 'c4'.repeat(16);
  let fx, sid, other;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-hl-works-', width: 1440, config: { newLook: false, permissionMode: 'auto', uiMode: 'pro' }, prepare: async f => {
      await f.request('POST', '/api/steward/visit', {});
      process.env.RUYI_HOME = f.home; process.env.WIN_CLAUDE_WORKBENCH_HOME = f.home;
      const s = loadServerInternals(['readConfig', 'createSession', 'saveSession', 'ensureStewardSession']);
      const session = await s.createSession({ title: '做一段走路', cwd: f.work }); sid = session.id;
      const said = (turnSeq, content, works) => session.messages.push({ role: 'user', content: '第 ' + turnSeq + ' 轮', turnSeq, createdAt: new Date(Date.now() + (turnSeq - 9) * 1000).toISOString() },
        { role: 'assistant', content, turnSeq, createdAt: new Date(Date.now() - 8500 + turnSeq * 1000).toISOString(), turnSummary: { turnSeq, filesChanged: [], commands: 0, artifacts: [], irreversible: [], works } });
      session.turnSeq = 2;
      said(1, '动作交给引擎了，做好告诉你。', [{ run: motionRun, component: 'motion', title: 'kimodo_generate', state: 'running' }]);
      said(2, '动作做好了，配音还在做。\n\n' + Array.from({ length: 30 }, (_, i) => '第 ' + (i + 1) + ' 步的说明。').join('\n\n'), [{ run: motionRun, component: 'motion', title: 'kimodo_generate', state: 'done', main: { ref: library[0].ref, type: 'motion.clip' }, files: 2, verdict: 'pass' },
        { run: voiceRun, component: 'voice', title: 'voice_generate', state: 'done', main: { ref: 'rlink:' + voiceRun + ':0', type: 'audio.speech' }, verdict: 'fail' }, { run: later, component: 'my-own-tool', title: 'make_it', state: 'running' }]);
      await s.saveSession(session);
      other = (await s.createSession({ title: '另一条线程', cwd: f.work })).id;
      const steward = (await s.ensureStewardSession(await s.readConfig())).session;
      steward.messages.push({ role: 'assistant', content: '', createdAt: new Date(Date.now() + 10).toISOString(), steward: { trigger: { kind: 'inbox', sessionId: sid, title: session.title, turnSeq: 2 }, say: '动作和配音都好了。', why: '', acts: [], actions: [] } });
      await s.saveSession(steward);
    } });
    const { evaluate } = fx, wait = (expression, tries = 300) => fx.waitForEval(expression, tries), q = JSON.stringify;
    const click = selector => evaluate(`(()=>{const n=document.querySelector(${q(selector)});if(!n)throw Error('missing '+${q(selector)});n.click();return 1})()`);
    const shot = async name => { const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE; if (dir && path.isAbsolute(dir)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot()); } };
    const rows = scope => evaluate(`[...document.querySelectorAll(${q(scope + ' .turn-work')})].map(n=>[n.dataset.run,n.querySelector('.turn-work-name').textContent,n.querySelector('.turn-work-state').textContent])`);
    const close = async () => { await click('.hl-dialog .modal-head button'); await wait("!document.querySelector('.hl-dialog')"); };
    await installPage(evaluate, work);

    // ---- the workbench ----------------------------------------------------------------------------------------------
    await fx.setLens('classic');
    // The page opens its last thread by itself. A click before that would be overtaken.
    await wait('!!state?.currentSession?.id', 100);
    await evaluate(`(async()=>{ const m=await import('/js/session-experience.js'); document.querySelector('[data-session-id=${q(sid)}]')?.click(); return 1; })()`);
    if (!await wait(`state?.currentSession?.id===${q(sid)}`, 40)) { await evaluate(`location.hash='';window.openSession?.(${q(sid)});1`); await wait(`state?.currentSession?.id===${q(sid)}`); }
    ok(await wait("document.querySelectorAll('.turn-summary .turn-work').length===4"), 'the card at the end of each turn names its works (open: ' + await evaluate('state?.currentSession?.id') + ', wanted: ' + sid + ')');
    const shown = await rows('.turn-summary');
    ok(shown[0][2] === '这一轮结束时还在做' && shown[1][1] === '动作 · 动作生成' && shown[1][2] === '做好了 · 2 个文件 · 检查通过', 'a row says what it is and how it stands: ' + q(shown));
    ok(shown[2][1] === '本地配音' && shown[2][2] === '做好了 · 有检查没通过' && shown[3][1] === 'my own tool', 'other components go by their names, tool names are not shown');
    ok(await evaluate("(()=>{const card=document.querySelectorAll('.turn-summary')[1];return card.querySelector('.turn-summary-head').textContent==='作品' && !card.querySelector('.turn-summary-body,.ts-toggle') && [...card.querySelectorAll('.turn-work-open')].every(b=>b.checkVisibility() && b.getBoundingClientRect().height>=28)})()"), 'a turn with nothing but works says so, and every row has its button');
    await shot('works-turn-card');
    await evaluate("(hl.calls.length=0,[...document.querySelectorAll('.turn-summary')][1].querySelector('.turn-work-open').click())");
    ok(await wait(`hl.calls.some(c=>c.action==='library' && c.run===${q(motionRun)} && c.sessionId===${q(sid)}) && !!document.querySelector('.hl-dialog .hl-entry')`), 'the button opens this work in the window of the thread');
    await close();

    // ---- the steward's view, while the workbench has another thread open ----------------------------------------------
    await evaluate(`(state.currentSession={...state.currentSession,id:${q(other)}},document.dispatchEvent(new CustomEvent('ruyi:thread-shown')),1)`);
    await fx.setLens('steward');
    const card = `.steward-deliverable[data-session-id="${sid}"]`;
    ok(await wait(`document.querySelectorAll(${q(card + ' .turn-work')}).length===3`), 'the delivery card has a row for every work of its turn');
    ok(await evaluate(`document.querySelector(${q(card + ' .steward-delivery-panel')}).hidden && [...document.querySelectorAll(${q(card + ' .turn-work-open')})].every(b=>b.checkVisibility())`), 'also while a long text is folded');
    const delivered = await rows(card);
    ok(delivered.length === 3 && delivered[2][2] === '还在做', 'the delivery says how things stand now: ' + q(delivered));
    await evaluate(`document.dispatchEvent(new CustomEvent('steward:open-thread',{detail:{sessionId:${q(sid)}}}))`);
    ok(await wait("document.querySelectorAll('#stewardDrawerWorks .turn-work').length===3 && !document.querySelector('#stewardDrawerWorks').hidden && document.querySelector('#stewardDrawerWorks .turn-work').dataset.run===" + q(motionRun)), "the steward's column shows the works of the thread, each once");
    ok(await evaluate("[...document.querySelectorAll('#stewardDrawerWorks .turn-work-open')].every(b=>b.checkVisibility())"), 'without opening anything first');
    await shot('works-steward');
    await evaluate("(hl.calls.length=0,document.querySelector('#stewardDrawerWorks .turn-work[data-run=\"" + voiceRun + "\"] .turn-work-open').click())");
    ok(await wait(`!!document.querySelector('.hl-dialog .hl-entry') && hl.calls.length>0 && hl.calls.every(c=>c.sessionId===${q(sid)})`), 'the window asks for the thread of the row, not for the one open in the workbench');
    ok(await evaluate("(()=>{const r=document.querySelector('.hl-dialog').getBoundingClientRect(),n=document.elementFromPoint(r.x+r.width/2,r.y+20);return !!n?.closest('.hl-dialog')})()"), 'and lies above the steward');
    await shot('works-steward-window');
    await close();
    // ---- what may only be looked at (155, 3.2; the server side is hyperlink-page.e2e.js) --------------------------------
    const openWorks = async () => { await evaluate("(hl.calls.length=0,document.querySelector('#stewardPageTabArtifacts').click(),document.querySelector('#stewardArtifactsWorksBtn').click())"); return wait("!!document.querySelector('.hl-dialog .hl-entry')"); };
    const hidden = () => evaluate("[...document.querySelectorAll('.hl-nav [data-section]')].filter(n=>n.hidden).map(n=>n.dataset.section).join()");
    await evaluate("(hl.looking=true,1)");
    ok(await openWorks() && await wait("document.querySelector('.hl-home')?.textContent.includes('只用指定的 MCP')"), 'a thread that may not use the component sees the works, and the window says so');
    ok(await wait("document.querySelector('.hl-nav [data-section=brief]').hidden") && await hidden() === 'brief,plans', 'what leads to a call is gone, the works, the timeline and the records are there');
    await shot('works-looking');
    await click('.hl-dialog .hl-nav [data-section=history]');
    await wait("document.querySelectorAll('.hl-dialog .hl-entry').length>1");
    await evaluate("([...document.querySelectorAll('.hl-dialog .hl-entry')].find(n=>/line-7|working|waiting/.test(n.textContent)||true).click())");
    await wait("!!document.querySelector('.hl-dialog [data-draft=run]')");
    await click('.hl-dialog [data-draft=run]');
    ok(await wait("document.querySelector('.hl-footer [role=status]').textContent.includes('不能用这个组件')") && await evaluate("!!document.querySelector('.hl-dialog') && document.querySelector('#stewardDrawerInput').value===''"), 'a wish it could not carry out is not written into its box');
    await close();
    // Out of reach is one component, not the window: what the others answer afterwards changes nothing for it.
    const bar = "document.querySelector('.hl-home')", counted = "document.querySelector('.hl-shelves [data-module=my-voice] .hl-id') && document.querySelector('.hl-shelves [data-module=asr] .hl-id')";
    const wants = async () => { await click('.hl-dialog .hl-nav [data-section=studio]'); await wait("!!document.querySelector('.hl-dialog .hl-modules')"); await click('.hl-dialog .hl-nav [data-section=library]'); return wait("!!document.querySelector('.hl-dialog .hl-entry')"); };
    await evaluate("(hl.looking=['motion'],1)");
    ok(await openWorks() && await wait(counted) && await wants() && await evaluate(bar + ".textContent.includes('只用指定的 MCP')") && await hidden() === 'brief,plans', 'motion out of reach: the window goes on saying so after it has counted the works of the others');
    await click('.hl-shelves [data-module=my-voice]');
    ok(await wait(bar + '.hidden') && await wait("document.querySelector('.hl-shelves [data-module=my-voice]').getAttribute('aria-pressed')==='true'"), 'on the shelf of a component it may use, it does not');
    await close();
    await evaluate("(hl.looking=['my-voice'],1)");
    ok(await openWorks() && await wait(counted) && await evaluate(bar + '.hidden') && await hidden() === '', 'the voice out of reach: nothing is said about motion, and nothing of it is gone');
    await click('.hl-shelves [data-module=my-voice]');
    ok(await wait('!' + bar + '.hidden && ' + bar + ".textContent.includes('只用指定的 MCP')"), 'its own shelf says it');
    await close();
    // The components could not be asked once: they are asked again.
    await evaluate("(hl.looking=false,hl.deaf=true,1)");
    ok(await openWorks() && await wait("hl.calls.some(c=>c.action==='modules')") && !await evaluate("!!document.querySelector('.hl-shelves [data-module=asr]')"), 'control: no answer about the components, no shelves');
    await evaluate("(hl.deaf=false,1)");
    ok(await wants() && await wait(counted), 'the next page asks again');
    await close();
    await evaluate("(hl.looking=false,hl.homes=[{id:'ab12ab12ab12ab12',name:'旧文件夹',path:'C:\\\\旧文件夹',works:2}],1)");
    ok(await openWorks() && await wait("document.querySelector('.hl-home button')?.textContent==='以前的文件夹「旧文件夹」里还有 2 件'"), 'a thread that changed its folder is told what stayed behind');
    await click('.hl-home button');
    ok(await wait("document.querySelector('.hl-home [data-home=back]') && hl.calls.at(-1).home==='ab12ab12ab12ab12'") && await hidden() === 'timeline,brief,plans,studio', 'there it looks, and only looks');
    await shot('works-home');
    await click('.hl-home button');
    ok(await wait("!document.querySelector('.hl-home [data-home=back]') && hl.calls.at(-1).home===undefined") && await hidden() === '', 'and comes back');
    await close();
    await evaluate(`(hl.away=${q(voiceRun)},hl.calls.length=0,document.querySelector('#stewardPageTabOverview').click(),document.querySelector('#stewardDrawerWorks .turn-work[data-run="${voiceRun}"] .turn-work-open').click())`);
    ok(await wait("document.querySelector('.hl-home [data-home=back]')?.previousSibling.textContent.includes('旧文件夹')"), 'a row whose work stayed in the old folder opens it there');
    ok(await wait("hl.calls.some(c=>c.action==='modules')") && await evaluate("hl.calls.filter(c=>c.action==='modules').every(c=>c.home===undefined)"), 'the components belong to the thread: that question names no folder');
    await click('.hl-home [data-home=back]');
    ok(await wait("!document.querySelector('.hl-home [data-home=back]')") && await wait(counted), 'back in the folder of today the shelves are there');
    await close();
    // Only a transcript stayed behind. The motion shelf is empty there, so the window shows the one that is not.
    await evaluate("(hl.away='',hl.awayHas=['asr'],1)");
    ok(await openWorks() && await wait("!!document.querySelector('.hl-home [data-home=ab12ab12ab12ab12]')"), 'the window offers the folder');
    await click('.hl-home [data-home=ab12ab12ab12ab12]');
    ok(await wait("document.querySelector('.hl-shelves [data-module=asr]')?.getAttribute('aria-pressed')==='true' && !!document.querySelector('.hl-dialog .hl-entry')"), 'and goes to the shelf that has something');
    ok(await evaluate("!document.querySelector('.hl-shelves [data-module=my-voice] .hl-id')"), 'the numbers are those of that folder');
    await evaluate("(hl.awayHas=null,1)");
    await close();
    await evaluate("(hl.homes=[],hl.away='',1)");
    // A wish of the window goes into the box of that thread and is not sent.
    await evaluate(`(hl.making=[{run:${q(motionRun)},profile:'motion',state:'running',progress:.20}],1)`);
    await evaluate("(document.querySelector('#stewardDrawerInput').value='先等等',document.querySelector('#stewardDrawerMore').open=true,hl.none=true,hl.unfinished={running:1,waiting:2},document.querySelector('#stewardDrawerWorksBtn').click())");
    ok(await wait("document.querySelector('.hl-empty')?.dataset.unfinished==='1/2'"), 'an empty shelf knows about works that are not here yet');
    ok(await evaluate("(()=>{const n=document.querySelector('.hl-empty');return n.textContent.includes('还有 1 件在做') && n.textContent.includes('2 件做完了，还没核对') && !!n.querySelector('[data-go=history]')})()"), 'and says how many');
    await shot('works-unfinished');
    ok(await wait("document.querySelector('.hl-making')?.textContent.includes('20%')"), 'the first job shows its progress');
    await evaluate('(hl.making[0].progress=.87,1)');
    ok(await wait("document.querySelector('.hl-making')?.textContent.includes('87%')"), 'an empty shelf follows progress without a count change');
    await evaluate('(hl.making=[],1)');
    await evaluate("(hl.none=false,hl.unfinished=null,document.querySelector('.hl-empty [data-go=history]').click())");
    ok(await wait("document.querySelector('.hl-nav [data-section=history]').getAttribute('aria-pressed')==='true' && document.querySelectorAll('.hl-entry').length>1"), 'its button leads to the records');
    await evaluate("([...document.querySelectorAll('.hl-entry')].find(n=>/line-7|working|waiting/.test(n.textContent)||true).click())");
    ok(await wait("!!document.querySelector('.hl-dialog [data-draft=run]')"), 'a running job offers a wish');
    await evaluate("(window.focused=[],document.addEventListener('steward:focus-thread',e=>focused.push(e.detail.sessionId)),1)");
    await click('.hl-dialog [data-draft=run]');
    ok(await wait("!document.querySelector('.hl-dialog') && document.querySelector('#stewardDrawerInput').value.startsWith('先等等\\n') && document.activeElement.id==='stewardDrawerInput'"), 'the wish stands in the box of this thread, after what was there');
    ok(await evaluate("!document.querySelector('#promptInput').value"), 'the message box of the workbench stays empty');
    ok(await evaluate(`focused.join()===${q(sid)}`), 'and the column stays with this thread from now on, also when it had been chosen by itself');

    // ---- a wish for a thread that is not in the column ---------------------------------------------------------------------
    const at = thread => `document.querySelector('#stewardDrawer').dataset.sessionId===${q(thread)}`, typed = "document.querySelector('#stewardDrawerInput').value";
    const look = async thread => { await click(`#railList [data-session-id="${thread}"] .steward-board-thread-title`); return wait(at(thread)); };
    const wish = async () => {
      await click(card + ' .turn-work-open');
      await wait("!!document.querySelector('.hl-dialog .hl-entry')");
      await click('.hl-dialog .hl-nav [data-section=history]');
      await wait("document.querySelectorAll('.hl-dialog .hl-entry').length>1");
      await evaluate("([...document.querySelectorAll('.hl-dialog .hl-entry')].find(n=>/line-7|working|waiting/.test(n.textContent)||true).click())");
      await wait("!!document.querySelector('.hl-dialog [data-draft=run]')");
      await click('.hl-dialog [data-draft=run]');
      return wait("!document.querySelector('.hl-dialog')");
    };
    // The board reads its rows again as after every change of the window, and then sets the column to the thread it knows.
    const refreshed = async () => {
      const reads = "performance.getEntriesByType('resource').filter(e=>/\\/api\\/missions(\\?|$)/.test(e.name)).length";
      await evaluate("performance.setResourceTimingBufferSize(5000)");
      const before = await evaluate(reads);
      await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      const read = await wait(`${reads}>${before}`);
      await sleep(700);
      return read;
    };
    await evaluate("document.querySelector('#stewardDrawerInput').value=''");
    ok(await look(other), 'the column shows another thread');
    await evaluate("document.querySelector('#stewardDrawerInput').value='给另一条的话'");
    ok(await wish() && await wait(`${at(sid)} && ${typed}.length>0 && !${typed}.includes('给另一条的话') && document.activeElement.id==='stewardDrawerInput'`), 'a wish from a delivery card brings its own thread into the column');
    const words = await evaluate(typed);
    ok(await refreshed() && await evaluate(`${at(sid)} && ${typed}===${q(words)}`), 'and it stays there when the board reads its rows again');
    ok(await look(other) && await evaluate(`${typed}==='给另一条的话'`), 'what was typed for the other thread is still there');
    // The board reads the newest rows only. The thread of an older card is not among them.
    await evaluate(`(()=>{const real=window.fetch;window.unlisted='';window.fetch=async(url,options={})=>{
      if(!unlisted || !/\\/api\\/missions\\?/.test(String(url))) return real(url,options);
      const headers=new Headers(options.headers);headers.delete('if-none-match');
      const reply=await real(url,{...options,headers}),data=await reply.json();
      window.cut=(window.cut||0)+1;
      return new Response(JSON.stringify({...data,missions:data.missions.filter(row=>row.sessionId!==unlisted)}),{status:200,headers:{'content-type':'application/json'}});};return 1})()`);
    await evaluate(`(unlisted=${q(sid)},document.querySelector('#stewardDrawerInput').value='',document.activeElement.blur(),1)`);
    ok(await refreshed() && await wait(`!document.querySelector('#railList [data-session-id="${sid}"]')`), 'a thread that is not among the rows of the board');
    ok(await wish() && await wait(`${at(sid)} && ${typed}.length>0`), 'its card can write a wish as well');
    const cut = await evaluate('window.cut');
    ok(await refreshed() && await evaluate(`window.cut>${cut} && ${at(sid)} && ${typed}.length>0`), 'and the column does not leave it while the words stand in the box');
    await evaluate("(document.querySelector('#stewardDrawerInput').value='',document.activeElement.blur(),1)");
    ok(await refreshed() && await evaluate('!(' + at(sid) + ')'), 'without words the column is free again');
    // A thread that was there and is gone, such as a deleted one, does not stay because of words.
    await evaluate("unlisted='',1");
    ok(await refreshed() && await look(other), 'a thread of the board');
    await evaluate(`(document.querySelector('#stewardDrawerInput').value='半句话',unlisted=${q(other)},1)`);
    ok(await refreshed() && await evaluate('!(' + at(other) + ')'), 'is let go when its row goes, also with words in the box');
    await evaluate("unlisted='',1");
    ok(await refreshed() && await look(sid) && await look(other), 'the row is back');
    // Folded by the user: the column does not unfold for events, but a wish must be seen.
    await evaluate("document.querySelector('#stewardDrawerInput').value=''");
    await click('#stewardSideToggleBtn');
    ok(await wait("!document.querySelector('#stewardSideStrip').hidden"), 'the column is folded');
    ok(await wish() && await wait(`${at(sid)} && ${typed}===${q(words)} && document.querySelector('#stewardDrawerInput').checkVisibility()`), 'then the wish is shown as well');
    ok(await refreshed() && await evaluate(`${at(sid)} && document.querySelector('#stewardDrawerInput').checkVisibility()`), 'and stays');
    await click('#stewardSideStrip');
    ok(await wait("document.querySelector('#stewardSideStrip').hidden"), 'unfolded again');

    // ---- the view changes behind the window --------------------------------------------------------------------------------
    const lens = mode => evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'`',ctrlKey:true,bubbles:true}))").then(() => wait(`document.documentElement.dataset.shellMode===${q(mode)}`));
    for (const [from, to, open] of [['steward', 'classic', card + ' .turn-work-open'], ['classic', 'steward', '.turn-summary .turn-work-open']]) {
      await click(open);
      ok(await wait("!!document.querySelector('.hl-dialog .hl-entry')") && await lens(to) && await wait("!document.querySelector('.hl-dialog')", 50), 'a window opened in the view "' + from + '" closes when the view changes, so no wish goes into a box out of sight');
      if (await evaluate("!!document.querySelector('.hl-dialog')")) await close();
    }

    // ---- another language -------------------------------------------------------------------------------------------------
    await evaluate("import('/js/i18n.js').then(m=>m.setLocale('en-US'))");
    ok(await wait("document.querySelector('#stewardDrawerWorks .turn-work-open')?.textContent==='Open'"), 'the rows follow the language');
    await fx.resize(390, 800);
    ok(await evaluate("(()=>{const n=document.querySelector('#stewardDrawerWorks');return !n.checkVisibility() || n.scrollWidth<=n.clientWidth+1})()"), 'and fit a narrow window');
  } catch (error) { suite.fail(error.stack || error.message); }
  finally { if (fx) await fx.close(); suite.done({ exit: true }); }
})();
