'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {startBrowserFixture} = require('./lib/browser-fixture');
const {createRunner} = require('./lib/harness');
const {video} = require('./lib/reference-media-fixtures');
const suite = createRunner('HYPERLINK PROJECT BROWSER');
const {ok} = suite;
const run = 'aa01bc87'.repeat(4), jobId = '9'.repeat(32), reader = '6'.repeat(32);
const mediaHash = createHash('sha256').update(video).digest('hex');
function take(n) {
  const sha256 = String(n).repeat(64);
  const preview = {ref:'rlink:'+reader+':'+n,candidate:n,type:'video',role:'preview',sha256:mediaHash,
    sourceSha256:sha256,sourceFps:30,sourceStart:0,sourceEnd:30,fps:30,frames:30,joints:15,frameAligned:true,bytes:video.length};
  return {run,jobId,ref:'rlink:'+run+':'+n,sha256,type:'motion.clip',role:'master',state:'partial',operation:'kimodo_generate',
    digest:'d'.repeat(64),candidate:n,frames:120,fps:30,joints:77,skeleton:'somaskel77',seed:41+n,batch:1,sample:n,fidelity:'generated',
    quality:{passed:false,acceptedCount:3,targetAccepted:4,limits:{maxContactDriftMetres:.10}},
    metrics:{maxRootStepMetres:.023,peakRotationDegrees:38.346,maxContactDriftMetres:.09,maxContactStepMetres:.003,contactPairs:30,contactChannelPairs:120},
    previews:[n === 3 ? {...preview,candidate:1} : preview]};
}
const takes = [take(1),take(2),take(3)];
const imports = [{run:'e'.repeat(32),jobId:'f'.repeat(32),operation:'motion_editor_import',state:'done',
  delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:78,sampledFrames:[0,59,119]},checks:[{name:'editor_asset_reload',status:'passed'}]},
  {run:'c'.repeat(32),jobId:'1'.repeat(32),operation:'motion_editor_import',state:'failed'}];
(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ok,prefix:'ruyi-hl-project-',config:{stewardEnabledV1:false,uiMode:'pro'},prepare:async f=>{
      f.sid=(await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink'})).json.session.id;
    }});
    const evaluate = fx.evaluate;
    const wait = expression => fx.waitForEval(expression,180);
    const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    const screenshot = async name => {
      const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE;
      if (!dir || !path.isAbsolute(dir)) return;
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,name+'.png'),await fx.screenshot());
    };
    if (!await wait('state?.currentSession?.id === '+JSON.stringify(fx.sid))) throw Error('thread did not open');
    await evaluate(`(() => {
      const request = window.fetch.bind(window);
      const items = ${JSON.stringify(takes)}, history = ${JSON.stringify(imports)};
      const media=Uint8Array.from(atob('${video.toString('base64')}'), c=>c.charCodeAt(0));
      window.hlTest={calls:[],urls:new Set(),corrupt:false};
      const store=URL.createObjectURL.bind(URL),release=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=blob=>{ const url=store(blob); if (blob.type==='video/mp4') hlTest.urls.add(url); return url; };
      URL.revokeObjectURL=url=>{ hlTest.urls.delete(url); release(url); };
      window.fetch=async (url,opts)=>{
        if (!String(url).startsWith('/api/hyperlink/')) return request(url,opts);
        const data=JSON.parse(opts.body);
        if (opts.method!=='POST' || !opts.headers['x-wcw-token'] || data.sessionId!==state.currentSession.id) throw Error('authentication');
        hlTest.calls.push(data);
        if (url==='/api/hyperlink/preview') {
          const bytes=media.slice();
          if (hlTest.corrupt) bytes[0]^=1;
          return new Response(bytes,{headers:{'Content-Type':'video/mp4'}});
        }
        const json=details=>Response.json({ok:true,...details});
        if (hlTest.reject) return json({ok:false,code:hlTest.reject});
        if (data.action==='library') return json({items,total:items.length,offset:0,editAllowed:true});
        if (data.action==='list') return json({items:history,total:history.length});
        if (data.action==='inspect') return json({receipt:history.find(r=>r.run===data.run)});
        throw Error('unmatched action: '+data.action);
      };
    })()`);
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===3") ,'three bound masters listed');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('3 / 4') && document.querySelector('.hl-metrics').textContent.includes('90 mm')"), 'partial batch and continuous-contact drift visible');
    ok(await evaluate("hlTest.calls.length===1 && hlTest.calls[0].action==='library'"), 'opening does not load previews or dispatch tools');
    await click('.hl-player button');
    ok(await wait("document.querySelector('.hl-player video')?.readyState>=2"), 'real local H.264 preview loads after digest check');
    if (!await evaluate("!!document.querySelector('.hl-player video')")) throw Error(await evaluate("document.querySelector('.hl-pane').textContent"));
    await click('.hl-player-controls button:nth-of-type(3)');
    ok(await wait("Math.abs(document.querySelector('.hl-player video').currentTime-1/30)<.005"), 'single-step uses zero-based source frames');
    await screenshot('review-dark');
    await click('.hl-entry:nth-child(3)');
    ok(await evaluate("hlTest.urls.size===0 && !document.querySelector('.hl-player') && document.querySelector('.hl-pane').textContent.includes('暂无匹配')"), 'switch revokes the blob and mismatched candidate is unavailable');
    await click('.hl-entry:nth-child(2)');
    await evaluate('hlTest.corrupt=true');
    await click('.hl-player button');
    ok(await wait("!!document.querySelector('.hl-player [role=alert]') && !hlTest.urls.size"), 'changed video bytes never become a playback URL');
    await evaluate('hlTest.corrupt=false');
    await click('.hl-player button');
    ok(await wait("document.querySelector('.hl-player video')?.readyState>=2"), 'manual retry can recover playback');
    await click('.hl-nav [data-section=history]');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('工程已回读验证') && !hlTest.urls.size"), 'project reload evidence requires a verified receipt');
    await click('.hl-entry:nth-child(2)');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('待核验')"),'failed editor write remains unverified');
    await evaluate("document.querySelector('#promptInput').value='Keep me'");
    await click('.hl-pane .hl-media button');
    ok(await evaluate("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.startsWith('Keep me\\n') && document.querySelector('#promptInput').value.includes('"+imports[1].jobId+"')"), 'verification only appends to the draft in this thread');
    await evaluate(`(async()=>{const {setLocale}=await import('/js/i18n.js');await setLocale('en-US');document.documentElement.dataset.theme='light';})()`);
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('Peak contact drift')"),'English metric labels');
    await fx.resize(390,780);
    ok(await evaluate("[...document.querySelectorAll('.hl-dialog, .hl-pane, .hl-entry, .hl-media, .hl-head')].every(n=>n.scrollWidth<=n.clientWidth+1)"), 'narrow controls and measurements fit');
    await screenshot('review-narrow');
    await fx.escape();
    ok(await wait("!document.querySelector('.hl-dialog')"),'Escape closes the dialog');
    await evaluate("hlTest.reject='rlink.protected'");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelector('.hl-content [role=alert]')?.textContent.includes('protected')"), 'protected data gets a reason instead of an empty list');
    await fx.escape();
    await evaluate('hlTest.reject=null');
    await click('#hyperlinkProjectBtn');
    ok(await wait("!!document.querySelector('.hl-player button')"), 'workspace can reopen after a protected result');
    await evaluate("state.currentSession.cwd += '-other'; document.querySelector('#workspacePicker').title='changed'");
    ok(await wait("!document.querySelector('.hl-dialog') && !hlTest.urls.size"),'changing folders releases all project state');
    ok(!fx.exceptions.length&&!fx.consoleErrors.length,'browser clean '+JSON.stringify([...fx.exceptions,...fx.consoleErrors]));
  } catch (e) { suite.fail(e.stack+' '+JSON.stringify(fx?.exceptions)); }
  finally { if (fx) await fx.close(); }
  suite.done({exit:true});
})();
