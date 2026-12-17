'use strict';
// Opt-in only. The supplied test registry must contain a completed two-take
// generation (only take 2 reviewed) and its downstream composition. All
// selections, markers and plans belong to the disposable fixture project.
// No fetch shims, provider credentials, resubmission or editor calls.
require('../lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {startBrowserFixture} = require('../lib/browser-fixture');
const {createRunner} = require('../lib/harness');
const [registry,...jobs] = process.argv.slice(2);
const suite = createRunner('HYPERLINK LIVE BROWSER');
const {ok} = suite;

(async () => {
  let fx;
  try {
    if (!path.isAbsolute(registry || '') || !fs.existsSync(path.join(registry,'components','kimodo.json')) ||
        jobs.length !== 2 || jobs.some(id=>!/^[a-f0-9]{32}$/.test(id))) {
      throw Error('Usage: node dev-harness/live/hyperlink-project.browser.js <absolute-test-registry> <generation-id> <composition-id>');
    }
    fx = await startBrowserFixture({
      ok,prefix:'ruyi-hl-live-',
      config:{stewardEnabledV1:false,uiMode:'pro',permissionMode:'acceptEdits',
        autoImportMcpServers:false,toolbox:{autoDiscover:true}},
      serverEnv:{RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')},
      beforeServe(f) {
        const out = execFileSync(process.execPath,[path.join(__dirname,'hyperlink-seed.js'),f.home,f.work,registry,...jobs],
          {encoding:'utf8',windowsHide:true,timeout:120000});
        const {masters,previews}=JSON.parse(out.trim().split('\n').at(-1));
        if (masters!==3 || previews!==1) throw Error('Expected three masters and one verified preview');
      },
      async prepare(f) {
        const result = await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink',mcpServers:['toolbox-kimodo']});
        f.sid=result.json.session.id;
      }
    });
    const click = selector => fx.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    const type = (selector,value) => fx.evaluate(`(() => {
      const i=document.querySelector(${JSON.stringify(selector)});
      i.value=${JSON.stringify(value)};
      i.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    const expect = async (expr,name) => {
      if (!await fx.waitForEval(expr,200)) throw Error('Timeout waiting for '+name);
      ok(true,name);
    };
    const screenshot = async name => {
      const dir=process.env.RUYI_HYPERLINK_UI_EVIDENCE;
      if (!dir || !path.isAbsolute(dir)) return;
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'live-'+name+'.png'),await fx.screenshot());
    };
    const first='.hl-entry[data-candidate="1"]',second='.hl-entry[data-candidate="2"]';
    const track='[data-group=selectVersion]', plan='[data-group=createPlan]';
    await expect('state?.currentSession?.id === '+JSON.stringify(fx.sid),'isolated thread is active');
    await click('#hyperlinkProjectBtn');
    await expect("document.querySelectorAll('.hl-entry').length===3",'real receipts loaded through authenticated project route');
    await click(first);
    ok(await fx.evaluate("!document.querySelector('.hl-player')"),'take 1 does not use the other preview');
    await click(second);
    await click('.hl-player button');
    await expect("document.querySelector('.hl-player video')?.readyState>=2",'take 2 serves and decodes its bound local review');
    await screenshot('preview');
    await click(track+' summary');
    await type(track+' input','walk');
    await click(track+' form button');
    await expect("!!document.querySelector('[data-group=selectVersion] .primary')",'new track can be explicitly selected');
    await click(track+' .primary');
    await expect("!!document.querySelector('[data-group=selectVersion] .hl-stack .hl-stack button:not(.primary)')",'track selection recorded');
    await click(track+' .hl-stack .hl-stack button');
    await expect("!!document.querySelector('[data-group=addMarker]') && document.querySelector('.hl-revision input').value==='1'",
      'first revision starts with a timeline');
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
    await click('.hl-pinning .primary');
    await expect("!!document.querySelector('[data-group=rebuild]') && !document.querySelector('.hl-player')",
      'uneven coverage leaves metrics and a rebuild estimate without playback');
    await click('[data-group=rebuild] summary');
    await click('[data-group=rebuild] button');
    await expect("!!document.querySelector('[data-group=createPlan]') && !!document.querySelector('.hl-jobs li')",
      'recorded composition recognized as a dependency');
    await screenshot('rebuild');
    await click(plan+' summary');
    await type(plan+' input','walk');
    await click(plan+' form button');
    await expect("!!document.querySelector('[data-group=createPlan] .primary')",'current track matches pinned clip');
    await click(plan+' .primary');
    await expect("!!document.querySelector('[data-group=createPlan] .hl-stack .hl-stack button:not(.primary)') && !document.querySelector('[role=alert].hl-sub')",
      'plan has been stored');
    await click('[data-section=plans]');
    await expect("!!document.querySelector('[data-group=plans]')",'plan appears in a separate query');
    await click('[data-group=plans] summary');
    await expect("!!document.querySelector('.hl-jobs li')",'stored plan resolves into jobs');
    await screenshot('plan');
    await click('[data-section=timeline]');
    await expect("document.querySelector('.hl-events button')?.textContent.includes('0.322') && document.querySelector('.hl-revision input').value==='2'",
      'planning preserves the selection revision and event');
    await click('.hl-channel button');
    await expect("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2'",'source clip reopened by its exact track reference');
    await click('[data-group=interval] summary');
    await click('[data-group=interval] .hl-tools button:nth-of-type(2)');
    await expect("document.querySelectorAll('.hl-jobs li').length>=2",'impact includes both composition and track');
    ok(!fx.exceptions.length && !fx.consoleErrors.length,'browser clean');
  } catch (e) {
    suite.fail(e.message);
  } finally {
    if (fx) await fx.close();
  }
  suite.done({exit:true});
})();
