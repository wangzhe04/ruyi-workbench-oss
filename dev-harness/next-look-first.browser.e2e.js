#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { contrast } = require('./lib/css-colour');
const { en, zh } = require('./lib/next-look-page');
const t = createRunner('NEXT LOOK FIRST BROWSER'), { ok } = t;

(async () => {
  let fx, requests = 0, answers = 0;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-next-first-', width: 1440, height: 900,
      config: { newLook: true, providers: [], activeProvider: undefined, engineMode: undefined, onboarding: undefined,
        useClaudeCode: false, theme: 'light', semanticRetrievalV1: false, stewardEnabledV1: false },
      provider: ctx => { answers++; ctx.text('OK'); ctx.stop(); } });
    fx.provider.on('request', () => { requests++; });
    const on = body => fx.evaluate(`(() => { const root = document.querySelector('.look-first'), one = css => root.querySelector(css); ${body} })()`);
    const wait = selector => fx.waitForEval(`!!document.querySelector('.look-first ${selector}') || null`, 150);
    const reopen = async patch => {
      await fx.request('POST', '/api/config', patch);
      await fx.reload();
      return wait('.first-box textarea');
    };
    const ready = await wait('.first-box textarea');
    ok(ready && await fx.waitForEval(`document.activeElement.matches('.first-box textarea') || null`, 80), 'A1 focus starts in the only box');
    for (const [locale, dict] of [['en-US', en], ['zh-CN', zh]]) for (const theme of ['dark', 'light']) {
      ok(await reopen({ theme, locale }), 'A2 opens in ' + locale + ' ' + theme);
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 740 : 900);
        await sleep(120);
        const got = await on(`
          const box = one('.first-box').getBoundingClientRect(), heading = one('h1'), primary = one('button.primary'),
            button = primary.getBoundingClientRect(), input = one('textarea'), page = one('.modal-body'), ground = getComputedStyle(one('.modal')).backgroundColor;
          return { width: box.width, centre: (box.left + box.right) / 2, aligned: Math.abs(box.left - heading.getBoundingClientRect().left),
            action: button.height >= 32 && button.right <= box.right && button.bottom <= box.bottom && input.getBoundingClientRect().bottom <= button.top + 1,
            fits: page.scrollWidth <= page.clientWidth && box.top >= 0 && box.bottom <= innerHeight,
            title: heading.textContent, name: input.getAttribute('aria-label'), theme: document.documentElement.dataset.theme,
            hidden: !root.innerText.includes('Claude Code'), colours: [[getComputedStyle(heading).color, ground],
              [getComputedStyle(one('.first-cost')).color, ground], [getComputedStyle(input, '::placeholder').color, ground],
              [getComputedStyle(primary).color, getComputedStyle(primary).backgroundColor]] };`);
        const tag = [locale, theme, width].join(' ');
        ok(got.theme === theme && got.title === dict['look.first.title'] && got.name === dict['look.first.paste'] && got.hidden, tag + ' language, accessible name and program visibility');
        ok(got.action && got.fits && Math.abs(got.centre - width / 2) <= 10 && got.aligned <= 1 && got.width === Math.min(560, width - 40), tag + ' centred, aligned, button clear of text');
        ok(got.colours.every(([ink, ground]) => contrast(ink, ground, {}, ground) >= 4.5), tag + ' text contrast at least 4.5');
      }
    }
    await on("one('textarea').focus(); return true");
    await fx.tab(); await fx.tab(); await fx.enter();
    ok(await wait('.first-fields') && await on("return document.activeElement === one('[data-prov-field=baseUrl]')"), 'B1 Tab twice and Enter opens the service fields');
    const address = 'http://127.0.0.1:' + fx.providerPort + '/v1', secret = 'sk-first-fixture-only';
    await fx.cdp.send('Input.insertText', { text: address });
    await on("one('[data-conn=extraHeaders] button').focus(); return true"); await fx.enter();
    await fx.tab(); await fx.escape();
    ok(await on("return document.activeElement === one('[data-conn=extraHeaders] button') && document.activeElement.getAttribute('aria-expanded') === 'false'"), 'B2 Escape closes only the header editor and restores focus');
    await fx.escape();
    ok(await on("return document.activeElement === one('.first-links button') && !!one('.first-box')"), 'B3 Escape returns to the company button');
    const paste = text => on("one('textarea').focus(); return true").then(() => fx.cdp.send('Input.insertText', { text }));
    await paste(address + '\nmodel=fake-model\nkey=••••');
    await fx.tab(); await fx.enter();
    ok(await on("return !!one('.first-status.bad') && !!one('.first-fields') && !!one('#setcatOutbound') && one('[data-prov-field=baseUrl]').value === " + JSON.stringify(address)), 'B4 unreadable key keeps the address, with network and certificate settings in place');
    await fx.escape();
    const full = address + '/chat/completions?api-version=2024-10-21';
    await paste('curl "' + full + '" -H "api-key: ' + secret + '" -H "X-Gateway-Token: private-header" --max-time 60');
    await fx.tab(); await fx.enter();
    await on("one('[data-conn=extraHeaders] button').click(); return true");
    await sleep(350);
    ok(await on(`return !one('.first-fields').innerText.includes('private-header') && one('[data-prov-field=extraHeadersValue]').type === 'password'
      && one('[data-prov-field=baseUrl]').value.indexOf('?') === -1 && one('[data-prov-field=exact]').checked
      && one('.modal-body').scrollWidth <= one('.modal-body').clientWidth`), 'B5 curl keeps the exact endpoint, hides header and query values and fits at 375');
    ok(requests === 0, 'B6 no service request while pasting, reviewing or changing fields');
    await on("one('.first-page button.primary').focus(); return true"); await fx.enter();
    ok(await fx.waitForEval(`document.querySelector('.look-first h1')?.textContent === ${JSON.stringify(zh['look.first.connected'])} || null`, 200) && answers === 1, 'C1 the list led to exactly one real question and answer');
    ok(await on(`return !root.textContent.includes('${secret}') && !root.textContent.includes('private-header') && !one('input,textarea')
      && window.state.config.providers.find(p => p.id === window.state.config.activeProvider)?.model === 'fake-model'`), 'C2 no secret left on the page and the selected model was saved');
    await fx.enter();
    ok(await fx.waitForEval("!document.querySelector('.look-first') && !!document.querySelector('#settingsModal #setcatOutbound') || null", 60), 'C3 Enter starts work and returns the network controls');
    await fx.reload(); await sleep(700);
    ok(await fx.evaluate("!document.querySelector('.look-first') && !!window.state.config.activeProvider"), 'C4 no first page for a configured service');
    ok(fx.exceptions.length === 0, 'D no exceptions in the page');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
