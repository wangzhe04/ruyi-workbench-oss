#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 in a real browser: "New task" in the new look (public/js/new-task.js). The page is there at once, the thread comes with the first thing that has to be kept in one.
//   A pressed three times: no thread; the first sentence makes one, with its file
//   B half a sentence and a file wait for the new task while another thread is read, and over a reload; neither goes into the other thread
//   C a model, a level of asking and a folder make the thread, with what is written; a menu that is only looked at does not
//   D an empty thread that is there already is opened again; the page of today makes a thread at once, as before
// RUYI_SHOT_DIR=<folder>: pictures of it.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('NEXT LOOK NEW TASK BROWSER'), { ok } = t;
const q = JSON.stringify, OLD = '提成计算表', heard = [];

(async () => {
  let fx = null;
  try {
    let old = '';
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-newtask-', width: 1440, height: 900, provider: ctx => { if (ctx.body.tools?.length) heard.push(q(ctx.messages.filter(one => one.role === 'user').at(-1).content)); ctx.text('好。'); return ctx.stop(); },
      config: { theme: 'light', uiMode: undefined, newLook: true, permissionMode: 'default', toolLoadingMode: 'full' }, prepare: async f => {
        fs.mkdirSync(path.join(f.work, '三季度')); await f.request('POST', '/api/config', { recentWorkspaces: [f.work, path.join(f.work, '三季度')], workspaces: [f.work, path.join(f.work, '三季度')].map(one => ({ path: one, read: true, write: true, execute: true })) }); old = (await f.request('POST', '/api/sessions', { title: OLD, cwd: f.work }))?.json?.session?.id;
      } });
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), all = (kind, host = document) => [...host.querySelectorAll(kind)], seen = node => Boolean(node?.checkVisibility()); ${body} })()`);
    const until = async (body, tries = 200) => { for (let i = 0; i < tries; i++) { const got = await on(body); if (got) return got; await sleep(50); } return null; };
    const press = async (selector, i = 0) => { const where = await on(`const node = all(${q(selector)}).filter(seen).at(${i}); if (!node) return null; node.scrollIntoView({ block: 'nearest' }); const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`); if (!where) return false;
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: where[0], y: where[1], button: 'left', clickCount: 1 }); await sleep(80); return true; };
    const dir = process.env.RUYI_SHOT_DIR, shots = async name => {
      if (dir) for (const theme of ['light', 'dark']) for (const width of [1440, 1100, 375]) {
        await on(`document.documentElement.dataset.theme = '${theme}'; return 1`); await fx.resize(width, width > 400 ? 900 : 740); await sleep(250); fs.mkdirSync(dir, { recursive: true });
        let png = null; for (let i = 0; i < 4 && !png; i++) png = await fx.screenshot().catch(() => sleep(500)); if (png) fs.writeFileSync(path.join(dir, `${name}-${width}-${theme}.png`), png);
      }
      await on(`document.documentElement.dataset.theme = 'light'; return 1`); await fx.resize(1440, 900);
    };
    const threads = async () => (await fx.request('GET', '/api/sessions')).json.sessions.map(one => one.id), type = text => fx.cdp.send('Input.insertText', { text });
    const attach = name => on(`const data = new DataTransfer(); data.items.add(new File(['x'], ${q(name)}, { type: 'text/csv' })); $('fileInput').files = data.files; $('fileInput').dispatchEvent(new Event('change', { bubbles: true })); return 1`);
    const files = () => on(`return all('#attachmentTray .attachment-pill').map(node => node.textContent.trim()).join()`), box = () => on(`return $('promptInput').value`), fresh = () => on(`return !window.state.currentSession && seen(document.querySelector('#messages .look-fresh')) && document.activeElement?.id === 'promptInput'`);
    const openOld = async () => { await on(`document.querySelector('#railList li[data-session-id="${old}"] .steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${old}'`); await sleep(300); };

    /* ═════ A ═════ */
    await fx.setLens('classic'); await until(`return Boolean(document.querySelector('#railList li[data-session-id="${old}"] .steward-board-thread-title'))`); await openOld();
    await on(`$('promptInput').focus(); return 1`); await type('给小王的那句还没写完'); for (let i = 0; i < 3; i++) { await press('#newSessionBtn'); await sleep(250); }
    ok(await fresh() && q(await threads()) === q([old]) && await box() === '', `A1 three presses: the page of a new task, and no thread more (${q([await threads(), await box()])})`);
    ok(await on(`return $('sessionTitle').textContent`) === '新任务', 'A1b and it is called that'); await shots('new-task');
    await attach('回款.csv'); await until(`return all('#attachmentTray .attachment-pill:not(.uploading)').length === 1`); await type('核对三季度回款'); await fx.enter();
    await until(`return window.state.currentSession?.messages?.some(one => one.role === 'assistant')`); await sleep(600);
    let all = await threads(); const first = await on(`return window.state.currentSession.id`);
    ok(all.length === 2 && first !== old && heard.length === 1 && heard[0].includes('核对三季度回款') && heard[0].includes('回款.csv') && await box() === '' && await files() === '', `A2 the first sentence makes it, with its file (${q([all.length, heard.map(one => one.slice(0, 120)), await box(), await files()])})`);
    await openOld(); ok(await box() === '给小王的那句还没写完' && await files() === '', `A3 what was begun in the thread before is still there (${q(await box())})`);

    /* ═════ B ═════ */
    await press('#newSessionBtn'); await sleep(300); ok(await fresh() && await box() === '', 'B1 another one is empty'); await type('再做一张汇总'); await attach('华东.csv'); await until(`return all('#attachmentTray .attachment-pill:not(.uploading)').length === 1`);
    await openOld(); ok(await box() === '给小王的那句还没写完' && await files() === '', `B2 a thread that is opened meanwhile gets neither the words nor the file (${q([await box(), await files()])})`);
    await press('#newSessionBtn'); await sleep(300); ok(await fresh() && await box() === '再做一张汇总' && (await files()).includes('华东.csv'), `B3 back at the new task both are there (${q([await box(), await files()])})`);
    await sleep(1200); await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return seen(document.querySelector('#messages .look-fresh')) && $('promptInput').value !== ''`);
    ok(await on(`return !window.state.currentSession`) && await box() === '再做一张汇总' && (await threads()).length === 2, `B4 and the words are there after a reload, on the same page (${q([await box(), (await threads()).length])})`);
    await openOld(); ok(await box() === '给小王的那句还没写完', `B5 and still not in the other thread (${q(await box())})`);

    /* ═════ C ═════ */
    await press('#newSessionBtn'); await sleep(300); const chip = kind => `#threadChips [data-chip="${kind}"]`, menu = () => on(`return all('#threadChips .steward-chip-menu').some(seen)`);
    await press(chip('model')); ok(await until(`return all('#threadChips .steward-chip-menu').some(seen)`), 'C1 the list of models opens without a thread'); await shots('new-task-model'); await fx.escape(); await sleep(200); ok(!await menu() && (await threads()).length === 2, 'C2 looked at only: no thread');
    await press(chip('permission')); await until(`return all('#threadChips .steward-chip-menu').some(seen)`); await press('.steward-chip-menu [data-permission-mode="plan"]');
    await until(`return window.state.currentSession?.permissionMode === 'plan'`); await sleep(500); all = await threads();
    ok(all.length === 3 && await box() === '再做一张汇总' && await on(`return window.state.currentSession.permissionMode`) === 'plan', `C3 the level is kept in the thread it makes, and the words come along (${q([all.length, await box()])})`);
    const third = await on(`return window.state.currentSession.id`); await on(`const box = $('promptInput'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);

    /* ═════ D ═════ */
    await press('#newSessionBtn'); await sleep(300); ok(await on(`return window.state.currentSession?.id === '${third}'`) && (await threads()).length === 3, 'D1 in an empty thread the press changes nothing');
    await openOld(); await press('#newSessionBtn'); await until(`return window.state.currentSession?.id === '${third}'`); ok(await on(`return window.state.currentSession?.id === '${third}' && document.activeElement.id === 'promptInput'`) && (await threads()).length === 3, 'D2 from another thread it goes back to the empty one');
    await fx.request('POST', `/api/sessions/${third}`, { title: '留着' }).catch(() => {}); await fx.request('PATCH', `/api/sessions/${third}`, { title: '留着' }); await openOld(); await until(`return window.state.sessions.some(one => one.id === '${third}' && one.title === '留着')`);
    await press('#newSessionBtn'); await sleep(300); ok(await fresh(), 'D3 one that has a name is left alone');
    const folder = await on(`const one = all('.look-fresh-folder').find(node => node.getAttribute('aria-pressed') !== 'true'); return one?.dataset.path || ''`), usual = await on(`return window.state.config.defaultWorkspace`);
    if (folder) { await press('.look-fresh-folder[aria-pressed="false"]'); await until(`return window.state.currentSession?.cwd === ${q(folder)}`); }
    ok(folder && await on(`return window.state.currentSession?.cwd`) === folder && await on(`return window.state.config.defaultWorkspace`) === usual, `D4 a folder is chosen for this task alone (${q([folder, await on(`return window.state.currentSession?.cwd`), usual])})`);
    const before = (await threads()).length; await fx.request('POST', '/api/config', { newLook: false }); await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return document.documentElement.dataset.look !== 'next' && Boolean(window.state.currentSession)`); await openOld(); await press('#newSessionBtn'); await until(`return window.state.currentSession?.id !== '${old}'`);
    ok((await threads()).length === before + 1 && await on(`return Boolean(window.state.currentSession)`), 'D5 the page of today makes a thread at once');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
