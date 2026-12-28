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
        ok(view.clear && view.columns === 3 && !view.wrong.length && min >= 4.5 && (width !== 1440 || view.width === 420),
          tag + ' three across, readable and reachable ' + q({ ...view, colours: min }));
        ok(await evaluate("document.querySelector('.look-work-chosen').innerText.includes(" + q(words['hl.versions.chosen']) +
          ") && document.querySelector('.look-work-grid > :last-child').innerText.includes('46%') && document.querySelector('.look-work-failed').innerText.includes(" +
          q(words['hl.making.again']) + ")"), tag + ' chosen, progress and retry');
        if (width >= 1120) ok(await position() === before,tag + ' conversation stays put');
        if (width === 1440 && locale === 'zh-CN' && theme === 'light') {
          ok(await wait("document.querySelector('.look-work-face img')?.naturalWidth>0 && !document.querySelector('.look-works canvas')"),'static poster');
          await evaluate("document.querySelector('.look-work-card').focus(),true");
          ok(await wait("document.querySelectorAll('.look-work-motion canvas').length===1"),'one moving thumbnail on focus');
          await enter('.look-work-job button + button');
          ok(await evaluate("document.getElementById('promptInput').value.includes('job-7')"),'stop request names just this job');
          await type('');
          await enter('.look-work-failed button + button');
          ok(await evaluate("document.getElementById('promptInput').value.includes('job-8')"),'retry prepares a draft');
          await type('');
        }
        await enter('.look-work-card');
        ok(await wait("document.activeElement.matches('.look-work-back') && document.querySelector('.look-work-line:not([hidden])')?.innerText.includes('挥手') && document.querySelectorAll('.look-work-player canvas').length===1"),tag + ' player, focus and reference');
        await enter('.look-work-card:last-child');
        ok(await wait("document.querySelector('.look-work-line')?.innerText.includes('2') && document.querySelector('.look-work-take [data-download]')"),tag + ' second version and download');
        if (width === 1440 && theme === 'light') {
          await enter('.look-work-back + button');
          ok(await wait("document.querySelector('.hl-dialog .hl-version[aria-current]')?.dataset.version==='2' && !document.querySelector('.look-works canvas')"),'Enlarge opens this exact version and releases its inline canvas');
          await enter('.hl-dialog .modal-head button');
          ok(await wait("!document.querySelector('.hl-dialog') && document.activeElement.matches('.look-work-back + button')"),'the window returns to Enlarge');
          await type('慢一点的那个再慢一点');
          ok(await wait("document.querySelectorAll('.look-work-line .hl-thumb').length===2"),'several matching versions');
          await enter('.look-work-line button:first-child');
          ok(await evaluate("document.activeElement.id==='promptInput' && !document.querySelector('.look-work-line .hl-thumb')"),'a choice gives focus back');
          await enter('.look-work-line button:last-child');
          ok(await evaluate("document.querySelector('.look-work-line').hidden"),'removable mention');
          await type('');
        }
        await fx.escape();
        ok(await wait(grid + " && document.activeElement.dataset.number==='1'"),tag + ' Escape returns to the work');
        await fx.escape();
        ok(await wait("document.activeElement.id==='lookResultBtn' && !document.querySelector('.look-work-line')") && before === await position(),tag + ' close and restore');
      }
    }
    await fx.resize(1440,900);
    await enter('#lookResultBtn');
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
    await send('慢一点的那个也快一点');
    const next = last('慢一点的那个也快一点')?.messages || [];
    ok(note.length && next.some(m => q(m) === q(note[0])) && !q(next.filter(m => m.role === 'user').at(-1)).includes(second.ref),'unchanged previous row, ambiguity sends no guess');
    ok(!fx.exceptions.length,'No browser errors ' + fx.exceptions.slice(0,3).join(' | '));
  } catch (error) { suite.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: suite.failures > 0 }); }
  suite.done({ exit: true });
})();
