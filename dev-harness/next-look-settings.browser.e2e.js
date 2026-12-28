#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { sleep } = require('./lib/browser-fixture');
const { en, openNextLookPage, zh } = require('./lib/next-look-page');
const t = createRunner('NEXT LOOK SETTINGS BROWSER'), { ok } = t;

function measure() {
  const page = document.querySelector('.look-settings'), rect = node => node.getBoundingClientRect();
  const rows = [...page.querySelectorAll('.look-settings-line')], search = page.querySelector('input');
  const buttons = [...page.querySelectorAll('button')].filter(node => node.checkVisibility());
  const texts = [...buttons, ...page.querySelectorAll('.look-settings-line strong, .look-settings-line span, .look-settings-choice > span')];
  const colours = texts.map(node => {
    let ground = node;
    while (getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)') ground = ground.parentElement;
    return [getComputedStyle(node).color, getComputedStyle(ground).backgroundColor];
  });
  colours.push([getComputedStyle(search, '::placeholder').color, getComputedStyle(search).backgroundColor]);
  return {
    names: rows.map(row => row.firstChild.textContent), search: search.getAttribute('aria-label'),
    accessible: rows.every(row => row.lastChild.textContent && document.getElementById(row.getAttribute('aria-controls')).hidden === (row.getAttribute('aria-expanded') === 'false')),
    chosen: page.querySelectorAll('.look-seg button[aria-pressed="true"]').length,
    fits: page.scrollWidth <= page.clientWidth + 1 && texts.every(n => rect(n).left >= 0 && rect(n).right <= innerWidth + 1 && n.scrollWidth <= n.clientWidth + 1),
    low: Math.min(...buttons.map(n => rect(n).height)), x: rect(search).left, width: rect(search).width, height: rect(search).height,
    ordered: rows.every((row, i) => !i || rect(rows[i - 1]).bottom <= rect(row).top),
    aligned: rows.every(row => rect(row.firstChild).left === rect(search).left), colours
  };
}

(async () => {
  let fx;
  try {
    const scene = await openNextLookPage({ ok, prefix: 'ruyi-settings-', config: { newLook: true, uiMode: 'simple', theme: 'light', locale: 'zh-CN' } });
    fx = scene.fx;
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), q = selector => document.querySelector(selector); ${body} })()`);
    const wait = query => fx.waitForEval(`(${query}) || null`, 150);
    const focus = selector => on(`q('${selector}').focus(); return true`);
    const enter = async selector => { await focus(selector); await fx.enter(); };
    const type = text => fx.cdp.send('Input.insertText', { text });
    const bounds = () => on(`return [$('threadNameBtn'), $('promptInput'), q('#messages .message')].map(n => { const r = n.getBoundingClientRect(); return [r.left,r.top,r.width,r.height].join(); }).join('|')`);
    await fx.setLens('classic'); await fx.resize(1440, 900); await scene.press('独自一条');
    await wait(`window.state.currentSession?.id === '${scene.ids['独自一条']}' && !!document.querySelector('#messages .message')`); await sleep(350);
    const before = await bounds();
    await enter('#openSettingsBtn');
    ok(await wait("document.activeElement.id === 'lookSettingsSearch'") && before === await bounds(), 'Settings takes focus without moving the conversation');
    await fx.key('Tab', { keyCode: 9 });
    ok(await on("return document.activeElement.dataset.line === 'services'"), 'Tab goes from search to the first sentence');
    await enter('[data-line=appearance]');
    await enter('.look-settings-choice [data-value=dark]');
    ok(await wait("window.state.config.theme === 'dark' && document.documentElement.dataset.theme === 'dark' && document.querySelector('[data-line=appearance]').textContent.includes('深色')"), 'the inline choice saves and changes the sentence');
    await enter('.look-settings-choice [data-value=en-US]');
    ok(await wait("window.state.config.locale === 'en-US' && document.activeElement.dataset.value === 'en-US'"), 'switching language keeps the keyboard on that choice');
    for (const [locale, words] of [['en-US', en], ['zh-CN', zh]]) for (const theme of ['light', 'dark']) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.dataset.theme = '${theme}'; return true; })`);
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 780 : 900); await sleep(300);
        const label = [locale, theme, width].join(' '), m = await fx.evaluate(`(${measure})()`);
        const ratio = Math.min(...m.colours.map(([ink, bg]) => contrast(ink, bg, {})));
        ok(m.names.length === 11 && m.names[0] === words['look.settings.services'] && m.names[8] === words['look.settings.appearance']
          && m.search === words['look.settings.find'] && m.accessible && m.chosen === 2, label + ' eleven named disclosures and two selections');
        ok(m.low >= 32 && m.fits && m.ordered && m.aligned && m.height === 40 && (width !== 1440 || m.x === 384 && m.width === 672) && ratio >= 4.5,
          label + ' ordered, aligned, no overflow, contrast ' + ratio.toFixed(2) + ' ' + JSON.stringify({ ...m, colours: undefined }));
        const was = await bounds();
        await on("$('lookResultBtn').click(); return true"); await sleep(300);
        const during = await bounds(), open = await on("return $('lookResultBtn').getAttribute('aria-expanded')");
        await on("$('lookShutBtn').click(); return true"); await sleep(300);
        ok(open === 'true' && was === during && was === await bounds(), label + ' opening and closing results leaves the talk in place');
      }
    }
    await fx.resize(1440, 900); await focus('[data-line=appearance]'); await fx.escape();
    ok(await on("return document.activeElement.dataset.line === 'appearance' && document.activeElement.getAttribute('aria-expanded') === 'false'"), 'Escape folds only the open sentence');
    await focus('#lookSettingsSearch'); await type(zh['settings.catalog.memoryRelevanceMaxV1']); await fx.enter();
    ok(await wait("document.activeElement.id === 'setcat_memoryRelevanceMaxV1' && document.activeElement.checkVisibility()"), 'a search opens a folded catalogue section and focuses its control');
    await fx.escape(); await fx.escape();
    ok(await on("return document.activeElement.id === 'lookSettingsSearch' && !$('lookSettingsSearch').value"), 'back through results to an empty search');
    await enter('.look-settings-all');
    ok(await on("return $('settingsTabs').checkVisibility() && $('settingsTabs').querySelectorAll('[data-stab]').length === 18 && !$('cfgUiMode').checkVisibility() && window.state.config.uiMode === 'simple'"), 'all tabs, no mode control, saved choice unchanged');
    await focus('#workspaceAddInput'); await type('draft-folder'); await fx.escape();
    await enter('[data-line=ask]'); await fx.escape();
    await fx.request('POST', '/api/config', { stewardMaxCostPerDay: 17 });
    ok(await wait("document.querySelector('[data-line=cost]').textContent.includes('17')"), 'a write from elsewhere updates spending');
    await fx.escape();
    ok(await wait("document.querySelectorAll('.modal-backdrop:not(.hidden)').length === 2"), 'closing still asks about an unsaved form behind the overview');
    await sleep(150); await fx.escape();
    ok(await wait("document.activeElement.id === 'workspaceAddInput' && document.activeElement.value === 'draft-folder' && document.activeElement.checkVisibility()"), 'cancel returns to the typed field with the draft intact');
    await on("$('workspaceAddInput').value = ''; $('workspaceAddInput').dispatchEvent(new Event('input', { bubbles: true })); return true");
    await fx.escape(); await fx.escape();
    ok(await wait("document.getElementById('settingsModal').classList.contains('hidden') && document.activeElement.id === 'openSettingsBtn'"), 'focus returns to the opener');
    ok(fx.exceptions.length === 0, 'no page errors ' + fx.exceptions.slice(0, 3).join(' | '));
  } catch (error) { t.fail('fatal: ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
