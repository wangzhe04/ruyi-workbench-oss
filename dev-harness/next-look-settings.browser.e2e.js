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
    aligned: rows.every(row => rect(row.firstChild).left === rect(search).left), colours,
    background: getComputedStyle(page.closest('.modal')).backgroundColor
  };
}

function appearanceGeometry() {
  const rect = selector => document.querySelector(selector).getBoundingClientRect();
  const search = rect('#lookSettingsSearch'), row = rect('[data-line="appearance"]');
  const choice = rect('.look-settings-choice .look-seg button');
  const chosen = document.querySelector('.look-settings-choice [aria-pressed="true"]');
  const close = rect('#settingsModal .modal-head [data-close-modal]');
  return [search.top, row.left, row.width, rect('[data-line="appearance"] span').left,
    choice.left, choice.height, rect('#lookSettings-appearance').height, close.left + close.width / 2,
    getComputedStyle(chosen, '::after').content];
}

function narrowRows() {
  const root = document.querySelector('.look-settings'), before = window.state.config;
  const name = 'LongName'.repeat(64) + '末尾';
  const repaint = config => {
    window.state.config = config;
    document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
  };
  try {
    repaint({ ...before, activeProvider: 'long', newThreadEngine: 'global', providers: [{ id: 'long', label: name, model: name }],
      defaultWorkspace: 'C:/' + name, workspaces: [{ path: 'C:/' + name }] });
    const rows = [...root.querySelectorAll('[data-line]')], bad = [];
    for (const row of rows) {
      const label = row.dataset.line, value = row.lastChild;
      if (label === 'appearance') continue;
      row.click();
      if (root.scrollWidth > root.clientWidth + 1 || (['folders', 'services'].includes(label)
          && (!value.textContent.includes(name) || value.scrollHeight > value.clientHeight + 1))) bad.push(label);
    }
    root.querySelector('[data-line="appearance"]').click();
    return bad;
  } finally { repaint(before); }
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
    const geometry = await fx.evaluate(`(${appearanceGeometry})()`);
    ok(geometry.join() === '80,372,696,492,588,32,92,1024,none', 'the search, open row, choices and close button line up ' + geometry.join());
    await enter('.look-settings-choice [data-value=dark]');
    ok(await wait("window.state.config.theme === 'dark' && document.documentElement.dataset.theme === 'dark' && document.querySelector('[data-line=appearance]').textContent.includes('深色')"), 'the inline choice saves and changes the sentence');
    await enter('.look-settings-choice [data-value=en-US]');
    ok(await wait("window.state.config.locale === 'en-US' && document.activeElement.dataset.value === 'en-US'"), 'switching language keeps the keyboard on that choice');
    await sleep(400);
    for (const [locale, words] of [['en-US', en], ['zh-CN', zh]]) for (const theme of ['light', 'dark']) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.dataset.theme = '${theme}'; return true; })`);
      for (const width of [1920, 1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 780 : 900); await sleep(300);
        const label = [locale, theme, width].join(' '), m = await fx.evaluate(`(${measure})()`);
        const ratio = Math.min(...m.colours.map(([ink, bg]) => contrast(ink, bg, {}, m.background)));
        ok(m.names.length === 10 && m.names[0] === words['look.settings.services'] && m.names[7] === words['look.settings.appearance']
          && m.search === words['look.settings.find'] && m.accessible && m.chosen === 2, label + ' ten named disclosures and two selections');
        ok(m.low >= 32 && m.fits && m.ordered && m.aligned && m.height === 40 && (width !== 1440 || m.x === 384 && m.width === 672) && ratio >= 4.5,
          label + ' ordered, aligned, no overflow, contrast ' + ratio.toFixed(2) + ' ' + JSON.stringify({ ...m, colours: undefined }));
        if (width === 375) {
          const bad = await fx.evaluate(`(${narrowRows})()`);
          ok(!bad.length, label + ' every row fits and long names open in full ' + bad.join());
        }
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
    for (const [key, id] of [['precheck', 'ovPrecheckBtn'], ['apply', 'ovApplyBtn']]) {
      await type(zh['settings.update.' + key]); await fx.enter();
      ok(await on(`const action = $('${id}'); return action.checkVisibility() &&
        document.activeElement === (action.disabled ? action.closest('.field-block') : action)`), key + ' search lands on the action or its disabled group');
      await fx.escape(); await fx.escape();
    }
    await enter('.look-settings-all');
    ok(await on("return $('settingsTabs').checkVisibility() && $('settingsTabs').querySelectorAll('[data-stab]').length === 18 && !$('cfgUiMode').checkVisibility() && window.state.config.uiMode === 'simple'"), 'all tabs, no mode control, saved choice unchanged');
    await focus('#workspaceAddInput'); await type('draft-folder'); await fx.escape();
    await enter('[data-line=ask]');
    const level = await on(`const field = $('cfgStewardDefaultPermission'), saved = field.value;
      field.value = saved === 'bypass' ? 'auto' : 'bypass';
      field.dispatchEvent(new Event('change', { bubbles: true })); return saved;`);
    ok(await on("return $('cfgStewardPermissionConfirm').checkVisibility()"), 'the inline permission change still needs confirmation');
    await fx.escape();
    ok(await on(`return $('cfgStewardPermissionConfirm').hidden && $('cfgStewardDefaultPermission').value === ${JSON.stringify(level)}
      && document.activeElement === $('cfgStewardDefaultPermission')`), 'Escape cancels the proposal and returns to the saved permission');
    await fx.escape();
    await enter('.look-settings-all');
    await on("document.getElementById('settingsBody').scrollTop = 90; return true");
    for (const next of [false, true]) {
      await on("document.getElementById('setcat_newLook').click(); return true");
      ok(await wait(`(document.documentElement.dataset.look === 'next') === ${next} && document.querySelectorAll('#settingsModal .look-settings').length === ${Number(next)} && document.querySelector('#stab-basic.active') && document.getElementById('workspaceAddInput').value === 'draft-folder' && Math.abs(document.getElementById('settingsBody').scrollTop - 90) < 3`), 'switching in place keeps the section, scroll and draft');
    }
    await on("document.querySelector('.look-settings-back').click(); return true");
    await enter('.look-settings-all'); await focus('#setcat_appendSystemPrompt'); await type('keep these words');
    await on("q('.setcat-tier-name').value = 'demo_tool'; q('.setcat-tier-add select').value = 'edit'; return true");
    await fx.request('POST', '/api/config', { outputStyle: 'concise', locale: 'en-US' });
    ok(await wait("document.querySelector('[data-line=style]').textContent.includes('Lead with the answer')"), 'a write from elsewhere updates the overview');
    ok(await wait("document.documentElement.lang === 'en-US' && document.querySelector('[data-line=services] strong').textContent === 'AI services'"), 'the other window’s language reaches the open overview');
    ok(await on("return document.activeElement === $('setcat_appendSystemPrompt') && document.activeElement.value.endsWith('keep these words')"), 'the edited field keeps its focus and text across the language change');
    ok(await on("return q('.setcat-tier-name').value === 'demo_tool' && q('.setcat-tier-add select').value === 'edit'"), 'an unfinished tool and its permission survive the same refresh');
    await fx.escape();
    ok(await wait("window.state.config.appendSystemPrompt?.endsWith('keep these words')"), 'leaving the field still saves the edit');
    await fx.escape();
    ok(await wait("document.querySelectorAll('.modal-backdrop:not(.hidden)').length === 2"), 'closing still asks about an unsaved form behind the overview');
    await sleep(150); await fx.escape();
    ok(await wait("document.activeElement.id === 'workspaceAddInput' && document.activeElement.value === 'draft-folder' && document.activeElement.checkVisibility()"), 'cancel returns to the typed field with the draft intact');
    await on("$('workspaceAddInput').value = ''; $('workspaceAddInput').dispatchEvent(new Event('input', { bubbles: true })); return true");
    await fx.escape(); await fx.escape();
    ok(await wait("document.getElementById('settingsModal').classList.contains('hidden') && document.activeElement.id === 'openSettingsBtn'"), 'focus returns to the opener');
    await on(`
      const fetch = window.fetch;
      window.fetch = (url, options) => {
        if (url !== '/api/status' || !options?.signal) return fetch(url, options);
        window.fetch = fetch;
        return Promise.reject(new DOMException('Timed out', 'TimeoutError'));
      };
      return true;`);
    await enter('#openSettingsBtn');
    ok(await wait("document.querySelector('.look-settings-notice button')?.checkVisibility() && document.querySelector('[data-line=style]').textContent.includes('Lead with the answer')"),
      'a timeout identifies stale settings and keeps the last known value');
    await enter('.look-settings-notice button');
    ok(await wait("document.querySelector('.look-settings-notice').hidden && document.activeElement.id === 'lookSettingsSearch'"),
      'retry reads the settings and returns to search');
    // The flat pages draw every line as a grid: what is hidden has to stay so, in the form of a schedule as well, whose fields come and go with the kind.
    const astray = await on(`return (async () => {
      const seen = [], look = where => { for (const node of document.querySelectorAll('#settingsBody [hidden]')) if (node.getClientRects().length) seen.push(where + ' ' + (node.id || node.className)); };
      for (const tab of document.querySelectorAll('#settingsTabs [data-stab]')) { if (!tab.getClientRects().length && tab.closest('[hidden], .hidden')) continue; tab.click(); await new Promise(done => setTimeout(done, 60)); look(tab.dataset.stab); }
      document.querySelector('#settingsTabs [data-stab="steward"]').click(); await new Promise(done => setTimeout(done, 60)); const form = document.getElementById('cfgStewardScheduleForm'); if (form.hidden) document.querySelector('#cfgStewardGroupSchedule button').click();
      const kind = form.querySelector('select'), fields = {}; for (const { value } of kind.options) { kind.value = value; kind.dispatchEvent(new Event('change', { bubbles: true })); look('schedule ' + value); fields[value] = [...form.querySelectorAll('.field-block')].filter(node => node.getClientRects().length).length; }
      return { seen, fields, title: document.querySelector('.look-settings-title').textContent, tab: document.querySelector('#settingsTabs [data-stab="steward"]').textContent }; })();`);
    ok(!astray.seen.length && astray.fields.monthly > 5 && astray.fields.cron < astray.fields.monthly && astray.title.trim() === astray.tab.trim(), 'hidden settings stay hidden on every page ' + JSON.stringify(astray));
    await on("document.querySelector('.look-settings-seek').click(); return true");
    ok(await wait("document.activeElement.id === 'lookSettingsSearch' && document.getElementById('settingsModal').classList.contains('look-overview')"), 'the search in the head of a page leads to the one that finds');
    await fx.escape();
    ok(fx.exceptions.length === 0, 'no page errors ' + fx.exceptions.slice(0, 3).join(' | '));
  } catch (error) { t.fail('fatal: ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
