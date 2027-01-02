#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0: the new look is the look (config.newLook, 01-config to:16; the mark on <html>, 01 serveStatic; the line of the first day, public/js/look-note.js). In a real browser:
//   F a new installation: the new look, nothing about going back
//   U a folder of 3.5 whose owner never chose: the new look, their threads, one line how to go back, in both languages, in both views, until one click
//   (who has chosen a look: new-look-kept.browser.e2e.js)
//   Each of them in both kinds of window (a tab of a browser; the window of the desktop, which brings chrome.webview along) and as from a slow disk: every picture that is
//   painted while the page comes up is taken down, and none of them may be in the other look. The browser still holds the note of 3.5, which said "the old one" to everybody.
// The settings of 3.5 are what the real 3.5.0 writes (unit/look-default.test.js). RUYI_SHOT_DIR: pictures.
const { createRunner } = require('./lib/harness'), { sleep } = require('./lib/browser-fixture'), { createFirstDay, en, of35, q, zh } = require('./lib/first-day');
const t = createRunner('NEW LOOK FIRST DAY BROWSER'), { ok } = t;
const fs = require('node:fs'), path = require('node:path');

(async () => {
  const { start, open, on, until, up, config, paints, line, says, press, reload } = createFirstDay(ok), gone = [];
  try {
    /* ═════ F ═════ */
    let fx = await start('fresh', {}, { beforeServe: f => { fs.rmSync(path.join(f.home, 'config.json')); } });
    await up(fx); await paints(fx, 'next', 'F1'); ok(await line(fx) === '' && (await config(fx)).newLook === true && !(await config(fx)).newLookSince, 'F2 nothing is said about going back: there was nothing before'); await fx.shot('first');
    gone.push(...fx.exceptions); await fx.close(); open.pop();

    /* ═════ U ═════ */
    fx = await start('from35', of35(undefined), { prepare: async f => { for (const title of ['三季度销售季报', '报价单第三版', '官网改版']) { const id = (await f.request('POST', '/api/sessions', { title, cwd: f.work })).json.session.id; await f.request('POST', '/api/chat/stream', { sessionId: id, message: '看一下', cwd: f.work }, 60000); } } });
    await up(fx); await paints(fx, 'next', 'U1'); await fx.evaluate(`window.dispatchEvent(new Event('resize'))`);
    ok(await line(fx) === says(zh) && (await fx.request('GET', '/api/sessions')).json.sessions.length === 3, 'U2 one line: the new look, every thread, back to the old one, and where the switch is ' + await line(fx)); await fx.shot('zh-steward');
    await fx.setLens('classic'); await sleep(400); ok(await line(fx) === says(zh), 'U3 above the other view as well'); await fx.shot('zh-work');
    const fits = async width => { await fx.resize(width, 800); await sleep(300); return on(fx, `return document.documentElement.scrollWidth <= innerWidth && [...$('lookNoteBar').children].every(one => { const r = one.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })`); };
    ok(await fits(900) && await fits(375), 'U4 it fits a narrow window'); await fx.resize(1440, 900);
    await fx.request('POST', '/api/config', { locale: 'en-US' }); await reload(fx); ok(await line(fx) === says(en), 'U5 in English, and still there when the page is opened again ' + await line(fx)); await fx.shot('en-work');
    await fx.request('POST', '/api/config', { theme: 'dark' }); await reload(fx); await fx.shot('en-dark'); await fx.request('POST', '/api/config', { theme: 'light', locale: 'zh-CN' }); await reload(fx);
    const other = (await fx.request('GET', '/api/status')).json.config.newLookSince; ok(Math.abs(Date.now() - Date.parse(other)) < 300000, 'U5b the day is counted from the first page that showed it ' + other);
    await fx.request('POST', '/api/config', { newLookSince: '' }); ok(await until(fx, `$('lookNoteBar').hidden`), 'U5c clicked away in another window: here as well'); await fx.request('POST', '/api/config', { newLookSince: new Date().toISOString() }); await until(fx, `!$('lookNoteBar').hidden`);
    await press(fx, 1); ok(await until(fx, `$('lookNoteBar').hidden`), 'U6 one click, and it is gone'); await reload(fx); let now = await config(fx); ok(await line(fx) === '' && now.newLook === true && now.newLookSince === '', 'U7 for good; the look stays');
    await fx.request('POST', '/api/config', { newLookSince: new Date().toISOString() }); await reload(fx); await press(fx, 0);
    ok(await until(fx, `document.documentElement.dataset.look !== 'next' && $('lookNoteBar').hidden && document.querySelector('.toast')?.textContent.includes(${q(zh['look.isOld'])})`), 'U8 back to the old one: at once, and it says where the switch is'); await fx.shot('zh-back');
    await paints(fx, 'old', 'U9'); now = await config(fx); ok(now.newLook === false && now.newLookSince === '', 'U10 kept as the word of the person');
    await fx.restart(); await reload(fx); ok(await on(fx, `return document.documentElement.dataset.look !== 'next'`) && (await config(fx)).newLook === false, 'U11 also after a new start');
    await fx.request('POST', '/api/config', { newLook: true }); await fx.request('POST', '/api/config', { newLookSince: new Date().toISOString() }); await fx.request('POST', '/api/config', { newLook: false }); ok((await config(fx)).newLookSince === '', 'U11b whoever chooses in Settings is not told how'); await until(fx, `document.documentElement.dataset.look !== 'next'`);
    await on(fx, `$('openSettingsBtn').click(); return 1`); await until(fx, `$('setcat_newLook')?.getClientRects().length`); ok(await on(fx, `return $('setcat_newLook').checked === false`), 'U12 the switch stands in Settings, and is off'); await on(fx, `$('setcat_newLook').click(); return 1`);
    ok(await until(fx, `document.documentElement.dataset.look === 'next'`) && await line(fx) === '', 'U13 and on again there: the new look, without the line'); gone.push(...fx.exceptions); await fx.close(); open.pop();
    ok(!gone.length, 'Z no error on the page ' + q(gone.slice(0, 2)));
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally { for (const fx of open) await fx.close().catch(() => {}); }
  t.done({ exit: true });
})();
