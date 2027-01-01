#!/usr/bin/env node
'use strict';
// 管家权限 on the page of the steward, new look (4.0, public/js/steward-rights.js): three levels over one table, what is always asked, the single switches under a fold.
// Whether the cells are true is held against the gates in unit/steward-free-hand.test.js; here it is that the page says what the program says, asks once before 放手, and fits.
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { en, zh } = require('./lib/next-look-page');
const t = createRunner('STEWARD RIGHTS BROWSER'), { ok } = t;

function measure() {
  const part = document.getElementById('cfgStewardRights'), body = document.getElementById('settingsBody'), rect = node => node.getBoundingClientRect(), edge = rect(part);
  const seen = [...part.querySelectorAll('th, td, button, li, h5, summary, .field-help')].filter(node => node.textContent.trim() && node.checkVisibility());
  const colours = [...part.querySelectorAll('tbody th, tbody td, thead button, li, h5')].map(node => { let ground = node; while (getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)') ground = ground.parentElement; return [getComputedStyle(node).color, getComputedStyle(ground).backgroundColor]; });
  return { rows: [...part.querySelectorAll('tbody tr')].map(row => [row.dataset.act, ...[...row.children].map(cell => cell.textContent)]), words: [...part.querySelectorAll('tbody tr')].map(row => [row.dataset.act, [...row.querySelectorAll('td')].map(cell => cell.dataset.word)]),
    levels: [...part.querySelectorAll('thead button')].map(one => [one.textContent, one.getAttribute('aria-pressed')]), on: [...part.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('td')].findIndex(cell => cell.classList.contains('on'))), always: [...part.querySelectorAll('li')].map(one => one.textContent),
    fits: body.scrollWidth <= body.clientWidth + 1 && seen.every(node => rect(node).left >= edge.left - 1 && rect(node).right <= edge.right + 1 && node.scrollWidth <= node.clientWidth + 1), colours, background: getComputedStyle(part.closest('.modal')).backgroundColor };
}
const SWITCHES = `Object.fromEntries(['Retry', 'Resume', 'Relay', 'NewThread', 'Answer', 'Schedule', 'Continue'].map(name => [name, document.getElementById('cfgStewardAuto' + name)]).concat([['Exempt', document.getElementById('cfgStewardExemptDelegation')]]).map(([name, box]) => [name, [box.type === 'checkbox' ? box.checked : box.value, box.disabled]]))`;

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-rights-', width: 1440, height: 900, provider: ctx => { ctx.text('好。'); ctx.stop(); }, config: { newLook: true, uiMode: 'simple', theme: 'light', locale: 'zh-CN', stewardAutoActions: { retry: true, resume: null, relay: false, newThread: true, answer: true, schedule: true, continueUnfinished: true }, stewardExemptDelegationV1: true } });
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), q = selector => document.querySelector(selector); ${body} })()`), wait = query => fx.waitForEval(`(${query}) || null`, 150);
    const stored = async () => (await fx.request('GET', '/api/status'))?.json?.config || {}, page = () => fx.evaluate(`(${measure})()`), press = level => on(`const one = q('#cfgStewardRights [data-level="${level}"]'); one.focus(); one.click(); return true`);
    const at = level => wait(`document.querySelector('#cfgStewardRights [data-level="${level}"]')?.getAttribute('aria-pressed') === 'true' && window.state.config.stewardRightsV1 === '${level}'`);
    const home = await on(`const group = $('cfgStewardGroupAuto'); return [group.parentNode.id, group.previousElementSibling?.id, group.className].join()`);
    await on("$('openSettingsBtn').click(); return true"); await wait("document.querySelector('.look-settings-line[data-line=steward]')");
    await on("q('[data-line=steward]').click(); return true"); await on(`[...document.querySelectorAll('#lookSettings-steward .look-settings-links button')].find(one => one.textContent === ${JSON.stringify(zh['settings.steward.group.rights'])}).click(); return true`);
    ok(await wait("document.querySelector('#cfgStewardRights tbody tr')?.checkVisibility()"), 'the line of the steward leads to the table');

    const told = (await fx.request('GET', '/api/steward/rights')).json, first = await page(), says = (act, word) => zh[`settings.steward.rights.${act}.${word}`] || zh[`settings.steward.rights.${word}`];
    ok(JSON.stringify(first.words) === JSON.stringify(told.rows.map(row => [row.act, row.words])) && first.rows.every(([act, title, ...cells]) => title === zh[`settings.steward.rights.${act}`] && cells.every((cell, i) => cell === says(act, told.rows.find(row => row.act === act).words[i]))), 'every cell is what the program says, in words');
    ok(JSON.stringify(first.levels) === JSON.stringify([['谨慎', 'false'], ['照现在', 'true'], ['放手', 'false']]) && first.on.every(i => i === 1) && first.always.join('|') === told.always.map(name => zh[`settings.steward.rights.always.${name}`]).join('|'), 'three levels, the one that counts stands out; below it what is always asked');
    const before = await on(`return ${SWITCHES}`); ok(before.Relay[0] === false && before.Resume[0] === '' && before.Answer[0] === true && !Object.values(before).some(([, off]) => off), 'the single switches are as they were stored');
    ok(await on("const fold = q('.rights-single'); return !fold.open && !$('cfgStewardAutoRetry').checkVisibility() && (fold.open = true) && $('cfgStewardAutoRetry').checkVisibility()"), 'they are under the fold 单独调整');

    await press('free'); ok(await wait("document.querySelectorAll('.confirm-panel .confirm-list li').length === 2"), 'going to 放手 is asked once, in two lines');
    await on("q('.confirm-panel [data-confirm=cancel]').click(); return true"); await sleep(300); ok((await stored()).stewardRightsV1 === 'usual' && (await page()).on[0] === 1, 'no means no: nothing is stored');
    await press('free'); await wait("document.querySelector('.confirm-panel [data-confirm=ok]')"); await on("q('.confirm-panel [data-confirm=ok]').click(); return true"); ok(await at('free'), 'yes: it is stored and the column moves');
    ok((await page()).on.every(i => i === 2) && await wait("document.activeElement.dataset.level === 'free'"), 'the whole column, and the keyboard stays on the level');
    const freely = await on(`return ${SWITCHES}`); ok(Object.entries(freely).every(([name, [value, off]]) => value === (name === 'Resume' ? 'on' : true) && !off), 'at 放手 every switch is on ' + JSON.stringify(freely));
    await on("$('cfgStewardAutoAnswer').click(); return true"); ok(await wait("document.querySelector('[data-act=answer]').lastChild.dataset.word === 'ask'") && (await stored()).stewardRightsOffV1?.join() === 'answer', 'one switch off: its cell says so');
    await press('free'); await sleep(200); ok(!await on("return q('.confirm-panel')"), 'the level that counts already asks nothing');
    await press('careful'); ok(await at('careful') && !await on("return q('.confirm-panel')"), 'less is not asked about'); await wait("document.getElementById('cfgStewardAutoRetry').disabled");
    const careful = await on(`return ${SWITCHES}`); ok(Object.entries(careful).every(([name, [value, off]]) => value === (name === 'Resume' ? 'off' : false) && off) && await on(`return q('.rights-note').textContent === ${JSON.stringify(zh['settings.steward.rights.single.careful'])}`), 'at 谨慎 none is on, none can be pressed, and one line says why');
    ok(await on(`return q('[data-line=steward] span').textContent === ${JSON.stringify(zh['look.settings.rights.careful'])}`), 'the front page of the settings says it, too');
    await press('usual'); ok(await at('usual'), 'back'); const again = await on(`return ${SWITCHES}`); ok(again.Relay[0] === false && again.Resume[0] === '' && again.Retry[0] === true && !Object.values(again).some(([, off]) => off) && await on("return q('.rights-note').hidden"), 'at 照现在 the switches are the person\'s own again ' + JSON.stringify(again));

    for (const level of ['free', 'usual']) {
      await fx.request('POST', '/api/config', { stewardRightsV1: level, confirm: true }); ok(await at(level), `another window chose ${level}: this one follows`);
      for (const [locale, words] of [['en-US', en], ['zh-CN', zh]]) for (const theme of ['light', 'dark']) {
        await fx.request('POST', '/api/config', { locale, theme }); await wait(`document.documentElement.dataset.theme === '${theme}' && document.querySelector('#cfgStewardRights thead button').textContent === ${JSON.stringify(words['settings.steward.rights.level.careful'])}`);
        for (const width of [1440, 900, 375]) {
          await fx.resize(width, width === 375 ? 780 : 900); await sleep(200); const m = await page(), ratio = Math.min(...m.colours.map(([ink, ground]) => contrast(ink, ground, {}, m.background)));
          ok(m.fits && ratio >= 4.5 && m.levels[0][0] === words['settings.steward.rights.level.careful'] && m.always.length === told.always.length, [level, locale, theme, width, 'fits, contrast', ratio.toFixed(2)].join(' '));
        }
      }
    }
    await fx.resize(1440, 900); await on("q('#settingsModal [data-close-modal]').click(); return true"); await sleep(300);
    ok(home === await on(`const group = $('cfgStewardGroupAuto'); return [group.parentNode.id, group.previousElementSibling?.id, group.className].join()`) && !await on("return $('cfgStewardRights')"), 'afterwards the page of today is as it was');
  } catch (error) { ok(false, error.stack || String(error)); } finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
