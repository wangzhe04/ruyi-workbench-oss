'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const {startBrowserFixture} = require('./lib/browser-fixture');
const {createRunner} = require('./lib/harness');
const t = createRunner('REVIEWED CHECKPOINT RESTORE');

async function main() {
  let fx, sid, otherSid, journal;
  const historical = '<before>\n' + 'long legacy line '.repeat(390) + '\n' + 'changed\n'.repeat(479) + 'last line';
  const current = 'peer edit\n' + 'after\n'.repeat(513) + '<current tail>';
  const rows = [];
  function seed(work, name, op, before, after, tool = 'file_write') {
    const file = path.join(work,name), entrySeq = rows.length;
    if (after != null) fs.writeFileSync(file,after);
    if (before != null) fs.writeFileSync(path.join(journal,'1-'+entrySeq+'.gz'),gzipSync(before));
    const row = {turnSeq:1,entrySeq,op,path:file,tool,bytes:before == null ? 0 : Buffer.byteLength(before),ts:new Date().toISOString()};
    rows.push(row);
    return row;
  }
  const item = {};
  try {
    fx = await startBrowserFixture({ config: { newLook: false },ok:t.ok,prefix:'ruyi-checkpoint-review-',
      async prepare(f) {
        otherSid = (await f.request('POST','/api/sessions',{title:'Other checkpoint fixture',cwd:f.work})).json.session.id;
        sid = (await f.request('POST','/api/sessions',{title:'Legacy checkpoint fixture',cwd:f.work})).json.session.id;
        journal = path.join(f.home,'checkpoints',sid);
        fs.mkdirSync(journal,{recursive:true});
        item.main = seed(f.work,'review.js','modify',historical,current,'turn_baseline');   // found by comparing the folder: can be the user's own work
        const middle = Array.from({length:12}, (_, i) => 'row ' + i);
        seed(f.work,'edits.txt','modify', ['old value\t',...middle,'旧文件'].join('\r\n'), ['new value',...middle,'新文件'].join('\n'));
        item.sibling = seed(f.work,'sibling.js','modify','sibling before','sibling stays');
        item.recreated = seed(f.work,'recreated.txt','delete','prior to delete','re-created afterwards');
        item.empty = seed(f.work,'empty.txt','modify','',null);
        item.absent = seed(f.work,'new-file.js','create',null,'');
        item.unreadable = seed(f.work,'bad-utf8.txt','modify','old',Buffer.from([0xff,0x61]));
        item.large = seed(f.work,'large.txt','modify','old',Buffer.alloc(256*1024+1,0x41));
        item.corrupt = seed(f.work,'damaged.txt','modify','old','current');
        fs.writeFileSync(path.join(journal,'1-'+item.corrupt.entrySeq+'.gz'),'invalid gzip');
        item.changedBefore = seed(f.work,'changed-before.txt','modify','old','current');
        fs.mkdirSync(path.join(f.work,'first'));
        fs.mkdirSync(path.join(f.work,'second'));
        fs.symlinkSync(path.join(f.work,'first'),path.join(f.work,'alias'),process.platform === 'win32' ? 'junction' : 'dir');
        item.moved = seed(f.work,'alias/same.txt','modify','historical','identical');
        fs.writeFileSync(path.join(f.work,'second','same.txt'),'identical');
        fs.writeFileSync(path.join(journal,'index.json'),JSON.stringify(rows));
      }});
    const subject = row => ({sessionId:sid,turnSeq:row.turnSeq,entrySeq:row.entrySeq});
    const diff = (row,review=true) => fx.request('GET','/api/checkpoints/diff?'+new URLSearchParams(subject(row))+(review?'&review=1':''));
    const restore = (row,reviewToken,extra={}) => fx.request('POST','/api/checkpoints/rollback',
      {...subject(row),reviewToken,confirmReviewedRestore:true,...extra});
    const token = async row => {
      const r = await diff(row);
      assert.match(r.json?.reviewToken || '',/^[a-f0-9]{48}$/,'complete comparison failed: '+JSON.stringify({status:r.status,error:r.json?.error}));
      return r.json.reviewToken;
    };
    const changed = r => !r.json?.ok || r.json.failed?.length > 0;
    assert.ok(changed(await fx.request('POST','/api/checkpoints/rollback',subject(item.main))));
    assert.equal(fs.readFileSync(item.main.path,'utf8'),current);
    assert.equal((await diff(item.main,false)).json.reviewToken,undefined);
    const first = await token(item.main);
    for (const invalid of [{sessionId:otherSid},{entrySeq:item.sibling.entrySeq},{turnSeq:2},{entrySeq:null},
      {confirmReviewedRestore:false},{reviewedCurrent:{state:'missing'}}]) {
      assert.equal((await restore(item.main,first,invalid)).status,409);
    }
    fs.writeFileSync(item.main.path,'new peer edit after preview');
    assert.ok(changed(await restore(item.main,first)));
    fs.writeFileSync(item.main.path,current);
    assert.equal((await restore(item.main,first)).status,409);
    t.ok(true,'ordinary legacy restore and forged, cross-checkpoint, whole-turn, stale and reused confirmations preserve disk');

    const beforeChange = await token(item.changedBefore);
    fs.writeFileSync(path.join(journal,'1-'+item.changedBefore.entrySeq+'.gz'),gzipSync('different history'));
    assert.ok(changed(await restore(item.changedBefore,beforeChange)));
    assert.equal(fs.readFileSync(item.changedBefore.path,'utf8'),'current');
    const beforeMove = await token(item.moved);
    fs.unlinkSync(path.join(fx.work,'alias'));
    fs.symlinkSync(path.join(fx.work,'second'),path.join(fx.work,'alias'),process.platform === 'win32' ? 'junction' : 'dir');
    assert.ok(changed(await restore(item.moved,beforeMove)));
    for (const dir of ['first','second']) assert.equal(fs.readFileSync(path.join(fx.work,dir,'same.txt'),'utf8'),'identical');
    t.ok(true,'changed historical bytes and a redirected same-content destination reject an old confirmation');

    const deleted = (await diff(item.recreated)).json;
    assert.equal(deleted.afterState,'file');
    assert.equal(deleted.after,'re-created afterwards');
    const attempts = await Promise.all([restore(item.recreated,deleted.reviewToken),restore(item.recreated,deleted.reviewToken)]);
    assert.equal(attempts.filter(r=>r.json?.ok && r.json?.reverted?.length === 1).length,1);
    assert.equal(attempts.filter(r=>r.status === 409).length,1);
    assert.equal(fs.readFileSync(item.recreated.path,'utf8'),'prior to delete');
    const empty = (await diff(item.empty)).json, absent = (await diff(item.absent)).json;
    assert.deepEqual([empty.beforeState,empty.afterState,empty.beforeBytes,empty.afterBytes],['file','missing',0,0]);
    assert.deepEqual([absent.beforeState,absent.afterState,absent.beforeBytes,absent.afterBytes],['missing','file',0,0]);
    for (const row of [item.unreadable,item.large,item.corrupt]) assert.ok(!(await diff(row)).json?.reviewToken);
    t.ok(true,'current re-created file is shown, duplicate confirmation writes once, missing and empty differ, partial or non-UTF-8 previews issue no token');

    await fx.setLens('classic');
    const rail = '#railList [data-session-id="'+sid+'"]';
    assert.ok(await fx.waitForEval('Boolean(document.querySelector('+JSON.stringify(rail+' .steward-board-thread-title')+'))'));
    await fx.evaluate('document.querySelector('+JSON.stringify(rail+' .steward-board-thread-title')+').click(); true');
    assert.ok(await fx.waitForEval('Boolean(document.querySelector('+JSON.stringify(rail+'.is-sel')+'))'));
    // Capture the normal comparison popup to inspect its document.
    await fx.evaluate("window.__reviewOpen=window.open.bind(window); window.open=(...args)=>(window.__reviewPopup=window.__reviewOpen(...args)); document.querySelector('[data-tab=changes]').click(); document.querySelector('#changesRefreshBtn').click(); true");
    const viewFor = name => "Array.from(document.querySelectorAll('#changesList .change-row')).find(row=>row.querySelector('.change-name')?.textContent===" + JSON.stringify(name) + ")?.querySelector('.change-view')";
    const view = viewFor('review.js');
    assert.ok(await fx.waitForEval('Boolean('+view+')'));
    await fx.evaluate(`(() => {
      const open = window.open;
      window.open = () => null;
      try { ${viewFor('edits.txt')}.click(); } finally { window.open = open; }
      return true;
    })()`);
    assert.ok(await fx.waitForEval('Boolean(document.querySelector("#changesPreview .cdiff-fold"))'));
    const inline = await fx.evaluate(`(() => {
      const box = document.querySelector('#changesPreview'), fold = box.querySelector('.cdiff-fold');
      const texts = [...box.querySelectorAll('.cdiff-text')];
      const range = document.createRange(), selection = document.getSelection();
      range.setStart(texts[0],0); range.setEnd(texts[1],texts[1].childNodes.length);
      selection.removeAllRanges(); selection.addRange(range);
      const copied = selection.toString(); selection.removeAllRanges();
      fold.focus(); fold.click();
      return [box.querySelector('.cdiff-note').textContent, copied, document.activeElement.textContent,
        box.querySelectorAll('.cdiff-line.ctx').length, [...box.querySelectorAll('mark')].map(m => m.textContent)];
    })()`);
    assert.match(inline[0], /\+2.*−2.*CRLF.*LF/);
    assert.deepEqual(inline.slice(1), ['old value\t\nnew value','row 3',12,['old','\t','new','旧','新']]);
    t.ok(true,'Separate edits keep their context, focus enters the fold and copied text omits gutters and whitespace symbols');
    // As a press of the person: without it the browser lets no window open, and the comparison falls back into the page.
    await fx.cdp.send('Runtime.evaluate',{expression:view+'.click(); true',userGesture:true});
    const panel = '(window.__reviewPopup?.document || document)';
    const reviewButton = panel+'.querySelector("[data-checkpoint-restore=review]")';
    const confirmButton = panel+'.querySelector("[data-checkpoint-restore=confirm]")';
    assert.ok(await fx.waitForEval('Boolean('+reviewButton+')'));
    assert.ok(await fx.waitForEval('Boolean('+panel+'.querySelector(".cdiff-long")?.clientWidth)'));
    assert.ok(await fx.evaluate('!window.__reviewPopup || window.__reviewPopup.document.title.includes("review.js")'));
    assert.ok(await fx.evaluate('('+panel+').documentElement.getAttribute("data-look") === document.documentElement.getAttribute("data-look")'));
    assert.ok(await fx.evaluate(`(() => { const doc = ${panel};
      const body = doc.querySelector(".cdiff-body"), line = body.querySelector(".cdiff-line");
      const range = doc.createRange(), selection = doc.getSelection();
      range.selectNodeContents(line); selection.removeAllRanges(); selection.addRange(range);
      const copied = selection.toString(); selection.removeAllRanges();
      const root = doc.documentElement, look = root.getAttribute("data-look");
      // Switching CSS alone skips the side view set by opening Changes in the app.
      const pane = body.closest(".tool-pane:not([data-side-view])");
      try {
        body.style.width = "230px";
        for (const next of [false, true]) {
          if (next && pane) pane.dataset.sideView = "tool";
          if (next) root.setAttribute("data-look", "next"); else root.removeAttribute("data-look");
          const gutter = line.querySelector(".cdiff-gutter");
          if (!body.clientWidth || body.scrollWidth > body.clientWidth + 1 || doc.defaultView.getComputedStyle(gutter).userSelect !== "none") return false;
        }
        const more = body.querySelector(".cdiff-more");
        more.focus(); more.click();
        return copied === "<before>" && body.tabIndex === 0 && doc.activeElement.classList.contains("cdiff-line");
      } finally {
        body.style.removeProperty("width");
        if (pane) delete pane.dataset.sideView;
        if (look) root.setAttribute("data-look", look); else root.removeAttribute("data-look");
      }
    })()`), 'The comparison fits both looks, copies only text and moves focus to the expanded line');
    assert.equal(await fx.evaluate('Boolean('+confirmButton+')'),false);
    await fx.evaluate(reviewButton+'.click(); true');
    const preview = await fx.evaluate('Array.from('+panel+'.querySelectorAll(".cdiff-review-text"),p=>p.textContent)');
    assert.deepEqual(preview,[current,historical]);
    // 外框不滚动:一行几千字的那一份也得折行,右边不许被切掉(要覆盖文件之前,人看的就是它)。
    const cut = await fx.evaluate('Array.from('+panel+'.querySelectorAll(".cdiff-review-text"),p=>p.scrollWidth-p.clientWidth)');
    assert.ok(cut.length === 2 && cut.every(px=>px <= 1),'both full texts fit their box, cut off '+cut.join(' / ')+' px');
    assert.equal(fs.readFileSync(item.main.path,'utf8'),current);
    // The window has to scroll by hand: the button that writes the file stands below two full texts. Clicking by script would not notice.
    const reach = await fx.evaluate(`(() => { const doc = ${panel}, view = doc.defaultView, button = ${confirmButton}, before = button.getBoundingClientRect().top, height = view.innerHeight;
      view.scrollTo(0, doc.documentElement.scrollHeight); button.scrollIntoView({ block: 'nearest' });
      const box = button.getBoundingClientRect(), held = [doc.documentElement, doc.body].map(node => view.getComputedStyle(node).overflowY).filter(way => way === 'clip' || way === 'hidden');
      return { popup: Boolean(window.__reviewPopup), before, height, scrolled: view.scrollY, top: box.top, bottom: box.bottom, held, hit: doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button }; })()`);
    assert.ok(reach.popup && reach.before > reach.height && reach.scrolled > 0 && !reach.held.length && reach.bottom <= reach.height && reach.hit, 'the comparison window scrolls down to the button that restores: '+JSON.stringify(reach));
    await fx.evaluate(confirmButton+'.click(); true');
    assert.ok(await fx.waitForEval('!'+confirmButton));
    assert.equal(fs.readFileSync(item.main.path,'utf8'),historical);
    assert.equal(fs.readFileSync(item.sibling.path,'utf8'),'sibling stays');
    t.ok(true,'Edge opens the actual Changes comparison, displays both complete texts beyond the summary limit and restores only the selected file after explicit confirmation');
    const place = path.join(journal,'undone'), said = '[...document.querySelectorAll("#toastTray .toast")].map(one=>one.textContent).join("|")';
    assert.ok(await fx.waitForEval(said+'.includes('+JSON.stringify(place)+')'),'the page names the place: '+await fx.evaluate(said));
    assert.deepEqual(fs.readdirSync(place).map(name=>fs.readFileSync(path.join(place,name),'utf8')),[current]);
    t.ok(true,'what the undo took away is kept, and the page says where');
  } finally { if (fx) await fx.close(); }
}
main().catch(error=>t.fail(error.stack)).finally(()=>t.done());
