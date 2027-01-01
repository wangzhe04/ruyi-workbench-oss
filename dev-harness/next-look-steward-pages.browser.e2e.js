#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// The new look in a real browser: 定时 · 约定 · 流水 · 记忆 of the steward stand in the column beside his talk (js/look-steward.js).
//   W wide: the talk stays, the lists are lent by Settings and go back to them, keys and Esc
//   N narrow and as narrow as a phone: the page lies over the talk, the way in is his name
//   O the old look has everything where it was
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { BESIDE, LINES, openNextLookPage, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK STEWARD PAGES BROWSER');
const { ok } = t;
const PAGES = ['schedule', 'agreed', 'decisions', 'memory'];

// In the page: lists with something in them. What the server says about them is tested elsewhere.
function lists(ids) {
  const at = (days, h) => { const day = new Date(Date.now() + days * 86400000); day.setHours(h, 5, 0, 0); return day.toISOString(); };
  const task = (id, title, more) => ({ id, title, describeKey: 'scheduler.describe.daily', describeParams: { time: '09:00' }, nextRunAt: at(1, 9), schedule: { kind: 'daily', at: '09:00' }, state: { enabled: true, lastResult: 'failed', lastMode: 'late' }, payload: { kind: 'prompt', text: title }, target: { kind: 'new-session' }, ...more });
  const row = (seq, days, tool, thread, basis) => ({ seq, at: at(days, 11), tool, targetSessionId: thread, permissionMode: 'acceptEdits', basis, args: {}, undoRef: null, costUsd: 0.5 });
  const answers = {
    '/api/scheduler/tasks': { tasks: [task('a', '复查合同到期日，再把快到期的三份单独列出来发给我看一眼'), task('b', '月底备份', { state: { enabled: false } })] },
    '/api/scheduler/tasks/a/runs': { runs: [{ at: at(-1, 9), outcome: 'succeeded', sessionId: ids['检查'] }] },
    '/api/steward/agreements': { entries: [{ id: '1', kind: 'wish', text: '发邮件前先给我看草稿', at: at(-2, 10), note: '' }] },
    '/api/steward/decisions': { rows: [row(3, 0, 'steward_decide', ids['首页'], { delegation: { categories: ['outbound_send'], riskNote: '只发给本人' } }), row(2, -1, 'steward_thread_new', ids['翻译'], { auto: true }), row(1, -9, 'steward_thread_new', ids['检查'], { auto: true })], total: 3 },
    '/api/steward/memory': { groups: { profile: [{ id: 'p', text: '管三条产品线', state: 'active', confidence: 0.8, useCount: 3, isNew: true }], preference: [], habit: [], focus: [], policy: [] }, counts: { isNew: 1, total: 1 } },
  };
  const real = window.fetch;
  window.fetch = (input, init) => { const url = new URL(input.url || input, location.href), said = (init?.method || 'GET') === 'GET' && answers[url.pathname]; return said ? Promise.resolve(Response.json({ ok: true, ...said })) : real(input, init); };
  return true;
}

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-steward-pages-', config: { newLook: true } });
    fx = page.fx; const { ids, hit } = page;
    const read = (fn, ...given) => fx.evaluate(`(${fn})(...${JSON.stringify(given)})`), until = (what, tries = 100) => fx.waitForEval(`(${what}) || null`, tries);
    await until(`document.documentElement.getAttribute('data-look') === 'next' && (${LINES}).length >= 7`, 300);
    await read(lists, ids);
    // Where the four stand in Settings, as the old look has them: to compare with at the end.
    const homes = () => read(() => ['cfgStewardNote', 'cfgStewardGroupSchedule', 'cfgStewardGroupDecisions', 'cfgStewardGroupMemory', 'cfgStewardMemoryPanel', 'cfgStewardDecisionsMoreBtn'].map(id => { const node = document.getElementById(id); return [id, node.parentElement.id || node.parentElement.className, node.previousElementSibling?.id || '', node.nextElementSibling?.id || ''].join('|'); }));
    const before = await homes();
    const focus = selector => fx.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus(), true`), open = async selector => { await focus(selector); await fx.enter(); };
    const seen = () => read(() => {
      const shown = node => Boolean(node && node.checkVisibility({ visibilityProperty: true })), box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
      const body = document.getElementById('lookHisBody'), his = document.getElementById('lookHis'), talk = document.querySelector('#stewardComposer');
      return { open: document.querySelector('#lookHisWords [aria-expanded="true"]')?.dataset.page || '', at: document.activeElement.id || document.activeElement.className, text: shown(his) ? body.innerText : '', his: shown(his) ? box(his) : null, talk: box(talk),
        feed: shown(document.getElementById('stewardFeed')) ? box(document.getElementById('stewardFeed')) : null, settings: shown(document.getElementById('settingsModal')), thread: shown(document.getElementById('promptInput')), aside: body.scrollWidth - body.clientWidth, wide: document.documentElement.scrollWidth - innerWidth };
    });
    const at = section => until(`document.getElementById('lookHis-${section}').getAttribute('aria-expanded') === 'true' && document.activeElement.id === 'lookHis-${section}' && document.getElementById('lookHisBody').innerText.trim().length > 4`);

    /* wide */
    await fx.resize(1440, 900); await fx.setLens('steward'); await until(`document.getElementById('lookHis-schedule').getClientRects().length`); await sleep(500);
    await open('#lookHis-schedule'); await at('schedule'); await until(`document.querySelectorAll('#lookHisBody .steward-schedule-row').length === 2 && document.getElementById('lookHis').clientWidth > 300 && !document.getAnimations().some(one => one.transitionProperty)`);
    const one = await seen();
    ok(one.open === 'schedule' && !one.settings && !one.thread && one.his[0] >= one.talk[2] && one.his[2] === 1440 && one.text.includes('复查合同到期日') && one.text.includes('09:00') && one.aside === 0 && await hit('#stewardComposerInput') === 'yes', `W1 the timed tasks stand beside his talk, and the talk can be written in (${JSON.stringify(one)})`);
    ok(!one.text.includes(zh['settings.steward.group.scheduleHint']) && !one.text.includes(zh['settings.steward.group.schedule']), 'W2 no second heading and no words that explain it');
    await fx.key('ArrowRight', { keyCode: 39 }); await fx.enter(); await at('agreed'); await until(`document.querySelector('#lookHisBody .steward-agreed-item')`);
    const two = await seen();
    ok(two.text.includes('发邮件前先给我看草稿') && !(await read(() => document.querySelector('.modal-backdrop:not(.hidden)'))) && await homes().then(now => now.join() === before.join()), 'W3 the arrow and Enter open what was agreed, no window, and the timed tasks are back in Settings');
    await open('#lookHis-decisions'); await at('decisions'); await until(`document.querySelectorAll('#lookHisBody .look-log li').length === 3`);
    const log = await read(() => ({ days: [...document.querySelectorAll('#cfgStewardDecisions h5')].map(node => node.textContent), names: [...document.querySelectorAll('.look-log-thread')].map(node => node.textContent), text: document.getElementById('cfgStewardDecisions').innerText, tables: document.querySelectorAll('#cfgStewardDecisions table').length }));
    ok(log.days.length === 3 && log.days[0] === '今天' && log.days[1] === '昨天' && log.names.join() === '首页,翻译,检查' && !log.tables && !/[¥$]|0\.5/.test(log.text) && log.text.includes('只发给本人'), `W4 what he did stands under the days, with the names of the threads and no money (${JSON.stringify(log)})`);
    await fx.escape();
    ok(await until(`document.getElementById('lookHis').hidden && document.activeElement.id === 'lookHis-schedule'`), 'W5 Esc shuts the column and the keyboard is back on the word that opened it');
    await open('#lookHis-memory'); await at('memory'); await focus('#stewardComposerInput'); await fx.escape();
    const three = await seen();
    ok(!three.open && three.at === 'stewardComposerInput', `W6 who writes to him goes on writing (${JSON.stringify(three.at)})`);
    await open('#lookHis-memory'); await at('memory'); await focus('#cfgStewardMemoryClearBtn'); await fx.enter(); await until(`!document.getElementById('cfgStewardMemoryClearConfirm').hidden`);
    await fx.escape(); const asked = await read(() => [document.getElementById('cfgStewardMemoryClearConfirm').hidden, document.getElementById('lookHis').hidden]);
    ok(asked.join() === 'true,false', 'W7 Esc takes back a question first, and the page stays');
    await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`); await until(`!document.getElementById('settingsModal').classList.contains('hidden')`);
    const lent = await homes(); await fx.escape(); await until(`document.getElementById('settingsModal').classList.contains('hidden')`);
    ok(lent.join() === before.join() && await until(`document.querySelector('#lookHisBody > #cfgStewardGroupMemory .steward-memory-item')`), 'W8 while Settings are open they have their list; then it is in the column again');
    // The list that Settings drew may still stand there and is drawn anew: Enter on a line that is being replaced goes nowhere.
    const first = async () => {
      await read(() => { for (const node of document.querySelectorAll('.look-log-thread')) node.dataset.old = ''; return true; });
      await open('#lookHis-decisions'); await at('decisions'); await until(`document.querySelectorAll('.look-log-thread:not([data-old])').length === 3`); await open('.look-log-thread');
    };
    await first();
    ok(await until(`document.getElementById('lookHis').hidden && ${BESIDE} && document.getElementById('threadNameBtn').textContent.includes('首页')`), 'W9 the name of a thread puts the thread in the place of the page');
    await fx.evaluate(`document.getElementById('lookShutBtn').click(), true`);
    ok(await until(`${BESIDE} === ''`, 50), 'W10 the same word shuts the thread');
    await first();
    ok(await until(`document.getElementById('lookHis').hidden && ${BESIDE}`), 'W10b also after the thread was shut before');
    await open('#lookHis-schedule'); await at('schedule'); await open('#appGearBtn'); await until(`!document.getElementById('appGearMenu').hidden`); await fx.escape();
    ok(await read(() => document.getElementById('appGearMenu').hidden && !document.getElementById('lookHis').hidden), 'W10c Esc shuts the menu that is open first, and the page stays');
    await fx.escape(); await until(`document.getElementById('lookHis').hidden`);
    await fx.setLens('classic'); await sleep(400);
    const entries = await read(() => ['schedule', 'memory'].map(one => getComputedStyle(document.querySelector(`[data-pocket="${one}"]`)).display !== 'none'));
    await open('#appGearBtn'); await focus('[data-pocket="memory"]'); await fx.enter(); await at('memory');
    const four = await seen();
    ok(entries.join() === 'true,true' && four.open === 'memory' && !four.settings && await read(() => document.documentElement.dataset.shellMode) === 'steward' && await read(() => getComputedStyle(document.querySelector('[data-pocket="memory"]')).display) === 'none', `W11 from the work it opens beside the steward (${JSON.stringify(four)})`);

    // Every word in the column and above it, on the ground it stands on; nothing is cut off at the side.
    const colours = () => read(() => {
      const words = [...document.querySelectorAll('#lookHisWords *, #lookHisBody *')].filter(node => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && [...node.childNodes].some(one => one.nodeType === 3 && one.data.trim()) && parseFloat(getComputedStyle(node).fontSize));
      const right = document.getElementById('lookHis').getBoundingClientRect().right;
      return { wide: words.filter(node => node.getBoundingClientRect().right > right + 1).map(node => node.className), pairs: words.map(node => { let ground = node; while (ground.parentElement && getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)') ground = ground.parentElement; return [getComputedStyle(node).color, getComputedStyle(ground).backgroundColor, node.className || node.tagName]; }) };
    });
    for (const theme of ['light', 'dark']) {
      await read(name => { document.documentElement.dataset.theme = name; return true; }, theme); await sleep(300);
      for (const width of [1440, 1181]) for (const section of PAGES) {
        await fx.resize(width, 900); await fx.evaluate(`document.querySelector('#lookHis-${section}[aria-expanded="false"]')?.click(), true`); await at(section); await sleep(250);
        const { wide, pairs } = await colours(), low = pairs.filter(([fg, bg]) => contrast(fg, bg, {}, bg) < 4.5);
        ok(pairs.length > 5 && !low.length && !wide.length, `C ${theme} ${width} ${section}: ${pairs.length} words can be read (${JSON.stringify([low.slice(0, 3), wide])})`);
      }
    }
    await read(() => { document.documentElement.dataset.theme = 'light'; return true; }); await fx.evaluate(`document.querySelector('#lookHis-memory[aria-expanded="false"]')?.click(), true`); await at('memory');

    /* no room beside the talk */
    await fx.resize(1100, 800); await sleep(300); const five = await seen();
    ok(five.his && five.his[3] <= five.talk[1] && five.his[1] === 0 && five.aside === 0 && !(five.wide > 0) && await hit('#stewardComposerInput') === 'yes' && await hit('#lookHisShutBtn') === 'yes', `N1 it lies over the talk and leaves the box (${JSON.stringify(five)})`);
    ok(await read(() => ['stewardFeed', 'stewardHeader'].every(id => getComputedStyle(document.getElementById(id)).visibility === 'hidden')), 'N1b what lies under it cannot be reached with the keyboard');
    await fx.escape(); await until(`document.getElementById('lookHis').hidden`); await sleep(200);
    ok(await fx.evaluate(BESIDE) === ids['首页'], 'N1b1 when his page is shut the thread that stood there before is there again'); await fx.evaluate(`document.getElementById('lookShutBtn').click(), true`); await sleep(200);
    const beside = [await hit('#lookHis-schedule'), await hit('#lookHis-memory')]; await page.press('首页'); await until(BESIDE); await sleep(200); const way = await hit('#lookShutBtn');
    ok(beside.join() === 'yes,yes' && way === 'yes' && await hit('#lookHis-schedule') !== 'yes', `N1b2 the words stand above his talk, and go when a thread lies over it, which has its way out (${beside}, ${way})`);
    await fx.evaluate(`document.getElementById('lookShutBtn').click(), true`); await sleep(300); await fx.resize(900, 800); await sleep(300); await page.press('首页');
    await until(BESIDE); const out = await hit('#lookShutBtn');
    ok(out === 'yes' && await hit('#lookHis-memory') !== 'yes', `N1c also in a window of 900 (${out})`);
    await fx.evaluate(`document.querySelector('[data-pocket="memory"]').click(), true`); await at('memory'); const only = await seen();
    ok(only.open === 'memory' && !only.thread, 'N1d a page takes the place of that thread');
    await fx.resize(375, 812); await sleep(300); const six = await seen();
    ok(six.his && six.his[0] === 0 && six.his[2] === 375 && six.his[3] === 812 && six.aside === 0 && !(six.wide > 0), `N2 as narrow as a phone it has all of it (${JSON.stringify(six)})`);
    await fx.evaluate(`document.getElementById('lookHisShutBtn').click(), true`); await until(`document.getElementById('lookHis').hidden`); await fx.evaluate(`document.getElementById('lookShutBtn').click(), true`); await sleep(200);   // the thread that stood there before, too
    ok(!(await read(() => document.getElementById('lookHisWords').getClientRects().length)), 'N3 without a page the words take no line');
    await open('.look-steward-name .look-name'); await until(`document.querySelector('.look-his-menu [data-page="agreed"]').getClientRects().length`); await open('.look-his-menu [data-page="agreed"]');
    const inside = await at('agreed'); await fx.escape();
    ok(inside && await until(`document.getElementById('lookHis').hidden && document.activeElement === document.querySelector('.look-steward-name .look-name')`), 'N4 they are in the menu of his name, and Esc returns there');

    await fx.setLens('classic'); await sleep(400); await fx.evaluate(`document.querySelector('[data-pocket="schedule"]').focus(), document.querySelector('[data-pocket="schedule"]').click(), true`); await at('schedule'); await fx.escape();
    ok(await until(`document.getElementById('lookHis').hidden && document.activeElement !== document.body && document.activeElement.checkVisibility({ visibilityProperty: true })`), 'N5 opened from the list, which is away now, the keyboard still has a place');

    /* the same lists in Settings */
    for (const width of [1440, 375]) {
      await fx.resize(width, 812); await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`); await until(`document.querySelector('.look-settings')`);
      await fx.evaluate(`document.querySelector('#settingsTabs [data-stab="steward"]').click(), true`);
      await until(`document.querySelectorAll('#cfgStewardGroupSchedule .steward-schedule-row').length === 2 && document.querySelectorAll('#cfgStewardGroupDecisions .look-log li').length === 3 && document.querySelector('#cfgStewardGroupMemory .steward-memory-item')`); await sleep(200);
      const there = await read(() => {
        const body = document.getElementById('settingsBody'), log = document.querySelector('.steward-decisions').getBoundingClientRect().right, all = selector => [...body.querySelectorAll(selector)];
        const now = { astray: all('[hidden]').filter(node => node.getClientRects().length).map(node => node.id || node.className), wide: body.scrollWidth - body.clientWidth, cut: all('.look-log-acts button').filter(node => node.getBoundingClientRect().right > log).length,
          cards: all('.steward-schedule-row, .steward-memory-item').filter(node => getComputedStyle(node).borderLeftWidth !== '0px').length,
          unmarked: all('.steward-schedule-actions button, .steward-memory-meta button, .look-log button').filter(node => { node.focus(); return !node.matches(':focus-visible') || getComputedStyle(node).boxShadow === 'none'; }).length };
        body.scrollTop = 900; now.far = body.scrollTop > 0; document.querySelector('#settingsTabs [data-stab="general"], #settingsTabs [data-stab="basic"]').click(); now.top = body.scrollTop; return now;
      });
      ok(!there.astray.length && there.wide === 0 && !there.cut && !there.cards && !there.unmarked && there.far && there.top === 0, `S ${width} they are lines there as well: nothing hidden shows, nothing is cut off, the keyboard can be seen, and the next page begins at its top (${JSON.stringify(there)})`);
      await fx.escape(); await fx.escape(); await until(`document.getElementById('settingsModal').classList.contains('hidden')`);
    }

    /* a thread out of Settings, and what was used */
    await fx.resize(1440, 900); await fx.setLens('steward'); await sleep(400);
    await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`); await until(`document.querySelector('.look-settings')`); await fx.evaluate(`document.querySelector('#settingsTabs [data-stab="steward"]').click(), true`);
    await until(`document.querySelector('#cfgStewardGroupDecisions .look-log-thread')`); await fx.evaluate(`document.querySelector('#cfgStewardGroupDecisions .look-log-thread').click(), true`);
    ok(await until(`document.getElementById('settingsModal').classList.contains('hidden') && ${BESIDE}`), 'T1 a thread that is pressed in the log in Settings is seen: Settings close and it stands beside the talk');
    await fx.evaluate(`document.getElementById('railUsedBtn').click(), true`);
    ok(await until(`document.documentElement.dataset.shellMode === 'classic' && document.getElementById('tab-usage').checkVisibility({ visibilityProperty: true })`) && !(await seen()).settings, 'T2 what was used today opens the page of what was used, out of his view as well');

    await fx.setLens('steward'); await sleep(400); await fx.resize(375, 812); await sleep(300); await fx.evaluate(`document.getElementById('railUsedBtn').click(), true`);
    ok(await until(`document.documentElement.dataset.shellMode === 'classic' && document.getElementById('tab-usage').checkVisibility({ visibilityProperty: true }) && document.activeElement.id === 'lookShutBtn' && document.activeElement.checkVisibility({ visibilityProperty: true })`), 'T3 as narrow as a phone the keyboard stands on the way back out of that page');
    await fx.evaluate(`document.getElementById('lookShutBtn').click(), true`); await sleep(300);

    /* the old look */
    await fx.resize(1440, 900); await open('#lookHis-memory'); await at('memory');
    await fx.request('POST', '/api/config', { newLook: false });   // saved, as a choice in Settings is: the page reads the configuration again whenever Settings open
    await fx.evaluate(`window.state.config.newLook = false, import('/js/look.js').then(look => { look.applyLook(false); return true; })`);
    await until(`document.documentElement.getAttribute('data-look') !== 'next'`);
    ok((await homes()).join() === before.join() && !(await read(() => document.querySelector('#lookHisWords, #lookHis, .look-his-menu, .has-page'))), 'O1 back in the old look all of it is in Settings again');
    await fx.evaluate(`document.querySelector('[data-pocket="agreed"]').click(), true`);
    ok(await until(`document.querySelector('.modal-backdrop:not(.hidden) .steward-agreed-item')`), 'O2 what was agreed opens in its window, as before');
    await fx.escape(); await until(`!document.querySelector('.modal-backdrop:not(.hidden)')`); await fx.setLens('steward'); await sleep(500);
    await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`); await until(`!document.getElementById('settingsModal').classList.contains('hidden')`); await fx.evaluate(`document.querySelector('#settingsTabs [data-stab="steward"]').click(), true`);
    await until(`document.querySelectorAll('#cfgStewardGroupSchedule .steward-schedule-row').length === 2`); await fx.evaluate(`[...document.querySelectorAll('.steward-schedule-row')][0].querySelectorAll('.steward-schedule-act')[3].click(), true`);
    await until(`document.querySelector('.steward-schedule-run-open')`); await fx.evaluate(`document.querySelector('.steward-schedule-run-open').click(), true`);
    ok(await until(`document.getElementById('settingsModal').classList.contains('hidden') && document.documentElement.getAttribute('data-look') !== 'next' && document.getElementById('stewardDrawer').checkVisibility({ visibilityProperty: true })`), 'O2b a thread out of the recent runs of a task is seen in the old look, too');
    ok(PAGES.every(name => zh['look.his.' + name]), 'O3 every page has a name');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
