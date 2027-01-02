#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 in a real browser: "New task" in the new look (public/js/new-task.js). The page is there at once, the thread comes with the first thing that has to be kept in one.
//   A pressed three times: no thread; the first sentence makes one, with its file
//   B half a sentence and a file wait for the new task while another thread is read, and over a reload; neither goes into the other thread
//   C a level of asking and the folder wait with what is written until the first send
//   D an empty thread that is there already is opened again; the page of today makes a thread at once, as before
//   E the service is slow, or its answer gets lost: others are deleted while the new task sends its first sentence; the open thread is deleted while somebody writes;
//     a model and "+ Folder" are pressed one after the other. One thread is made, and no sentence is lost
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
    const openOld = async () => { await until(`return Boolean(document.querySelector('#railList li[data-session-id="${old}"] .steward-board-thread-title'))`); await on(`document.querySelector('#railList li[data-session-id="${old}"] .steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${old}'`); await sleep(300); };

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
    await sleep(300);
    ok((await threads()).length === 2 && await box() === '再做一张汇总' && await on("return !window.state.currentSession && document.querySelector('#threadChips [data-chip=permission]').dataset.level === 'plan'"), 'C3 the level and draft wait on the page');
    await on("$('promptInput').focus(); return 1"); await fx.enter();
    await until("return window.state.currentSession?.messages?.some(one => one.role === 'assistant')");
    ok((await threads()).length === 3 && await on("return window.state.currentSession?.permissionMode === 'plan'") && heard.at(-1).includes('再做一张汇总'), 'C4 the first send takes both');

    /* ═════ D ═════ */
    const third = (await fx.request('POST', '/api/sessions', {})).json.session.id;
    await fx.cdp.send('Page.reload'); await sleep(1500);   // nobody tells the page of an empty thread that was made elsewhere
    await until(`return window.state.sessions.some(one => one.id === '${third}')`); await press('#newSessionBtn');
    await until(`return window.state.currentSession?.id === '${third}'`); await press('#newSessionBtn');
    ok(await on(`return window.state.currentSession?.id === '${third}'`) && (await threads()).length === 4, 'D1 in an empty thread the press changes nothing');
    await openOld(); await press('#newSessionBtn'); await until(`return window.state.currentSession?.id === '${third}'`); ok(await on(`return window.state.currentSession?.id === '${third}' && document.activeElement.id === 'promptInput'`) && (await threads()).length === 4, 'D2 from another thread it goes back to the empty one');
    await fx.request('POST', `/api/sessions/${third}`, { title: '留着' }).catch(() => {}); await fx.request('PATCH', `/api/sessions/${third}`, { title: '留着' }); await openOld(); await until(`return window.state.sessions.some(one => one.id === '${third}' && one.title === '留着')`);
    await press('#newSessionBtn'); await sleep(300); ok(await fresh(), 'D3 one that has a name is left alone');
    const folder = await on(`const one = all('.look-fresh-folder').find(node => node.getAttribute('aria-pressed') !== 'true'); return one?.dataset.path || ''`), usual = await on(`return window.state.config.defaultWorkspace`);
    const selected = () => on("return document.querySelector('.look-fresh-folder[aria-pressed=true]')?.dataset.path");
    await press('.look-fresh-folder[aria-pressed="false"]');
    ok(folder && await selected() === folder && await on('return !window.state.currentSession && window.state.config.defaultWorkspace') === usual && (await threads()).length === 4, 'D4 a folder alone makes no thread');
    await openOld(); ok((await threads()).length === 4, 'D4a leaving the page leaves no thread');
    await press('#newSessionBtn'); await sleep(300); ok(await selected() === folder, 'D4b the task still has its folder');
    await press(chip('permission')); await until(`return all('#threadChips .steward-chip-menu').some(seen)`); await press('.steward-chip-menu [data-permission-mode="plan"]'); await sleep(200);
    await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return seen(document.querySelector('#messages .look-fresh'))`);
    ok(await selected() === folder && await on("return document.querySelector('#threadChips [data-chip=permission]').dataset.level === 'plan'"), 'D4b2 and its folder and its rights after a reload, like its words'); await on(`$('promptInput').focus(); return 1`);
    await type('用选好的文件夹'); await fx.enter(); await until("return window.state.currentSession?.messages?.some(one => one.role === 'assistant')");
    const mine = await on('return window.state.currentSession.id');
    ok(await on('return window.state.currentSession.cwd') === folder && (await threads()).length === 5, 'D4c one new thread in the chosen folder'); ok(await on(`return window.state.currentSession.permissionMode === 'plan' && localStorage.getItem('wcw.newTask') === null`), 'D4c2 with its rights, and they wait for nobody else');
    await until(`return Boolean(document.querySelector('#railList li[data-session-id="${mine}"]'))`);
    await on(`document.querySelector('#railList li[data-session-id="${mine}"] .steward-board-thread-title').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })); document.querySelector('.rail-picks [data-pick="archive"]').click(); return 1`);
    await until(`return !document.querySelector('#railList li[data-session-id="${mine}"]')`); await press('#newSessionBtn'); await sleep(300); ok(await fresh(), 'D4d once it is put away the press makes a new task');

    /* ═════ E ═════ */
    await openOld(); await press('#newSessionBtn'); await sleep(300); ok(await fresh(), 'E1 a thread with a folder of its own is not given to the next task');
    // What the service does is done at once; its answer waits until it is let go. lose: it never comes. The folder window of Windows is not opened here.
    await on(`const real = window.fetch; window.held = {}; window.lose = ''; window.asked = []; window.fetch = async (input, init) => {
      const url = String(input?.url || input), posts = init?.method === 'POST', what = url === '/api/session/remove' ? 'remove' : url === '/api/sessions' && posts ? 'make' : url === '/api/session/second-folder' && posts ? 'folder' : ''; if (what) window.asked.push(what);
      if (what === 'folder') return new Response(JSON.stringify({ ok: true, folders: [], cancelled: true }), { headers: { 'content-type': 'application/json' } });
      const got = await real(input, init); if (!what) return got; if (window.held[what]) await window.held[what].wait; if (window.lose === what) throw new TypeError('Failed to fetch'); return got;
    }; window.slow = what => { let go; window.held[what] = { wait: new Promise(done => { go = done; }), go: () => { delete window.held[what]; go(); } }; }; return 1`);
    const make = async title => (await fx.request('POST', '/api/sessions', { title })).json.session.id, line = id => `document.querySelector('#railList li[data-session-id="${id}"]')`;
    const remove = async ids => { for (const id of ids) await until(`return Boolean(${line(id)})`); await on(`for (const id of ${q(ids)}) document.querySelector('#railList li[data-session-id="' + id + '"] .steward-board-thread-title').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })); document.querySelector('.rail-picks [data-pick="delete"]').click(); return 1`);
      await until(`return Boolean(document.querySelector('.confirm-panel [data-confirm="ok"]'))`); await on(`document.querySelector('.confirm-panel [data-confirm="ok"]').click(); return 1`); await until(`return window.asked.includes('remove')`); };
    const begin = async () => { await on(`window.asked = []; return 1`); }, let_go = what => on(`window.held.${what}.go(); return 1`), count = () => on(`return window.asked.filter(one => one === 'make').length`);

    let some = [await make('旧一'), await make('旧二')]; await openOld(); const were = (await threads()).length; await begin(); await on(`slow('remove'); slow('make'); return 1`); await remove(some);
    await press('#newSessionBtn'); await sleep(300); ok(await fresh(), 'E2 a new task while two others are deleted'); await type('删除的时候写的第一句'); await fx.enter(); await until(`return window.asked.includes('make')`);
    await let_go('remove'); await until(`return !${line(some[0])} && !${line(some[1])}`); await sleep(400); await let_go('make'); await until(`return window.state.currentSession?.messages?.some(one => one.role === 'assistant')`); await sleep(500);
    ok(heard.at(-1).includes('删除的时候写的第一句') && await box() === '' && await on(`return window.state.currentSession.messages[0].content`) === '删除的时候写的第一句' && await count() === 1 && (await threads()).length === were - 1, `E3 its first sentence arrives in the one thread that was made for it (${q([heard.at(-1).slice(0, 80), await box(), await count(), (await threads()).length, were])})`);

    some = [await make('旧三'), await make('旧四')]; await until(`return Boolean(${line(some[0])})`); await on(`${line(some[0])}.querySelector('.steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${some[0]}'`); await sleep(300);
    await begin(); await on(`slow('remove'); return 1`); await remove(some); await on(`$('promptInput').focus(); return 1`); await type('按了删除以后才写的'); await let_go('remove'); await until(`return !window.state.currentSession`); await sleep(400);
    ok(await on(`return !window.state.currentSession && window.state.newTask`) && await box() === '按了删除以后才写的', `E4 the open one is deleted while somebody writes: the page of a new task, and the sentence is in its box (${q(await box())})`); await on(`const box = $('promptInput'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);

    some = [await make('旧五')]; await until(`return Boolean(${line(some[0])})`); await on(`${line(some[0])}.querySelector('.steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${some[0]}'`); await sleep(300);
    await begin(); await on(`window.lose = 'remove'; return 1`); await remove(some); await until(`return !window.state.currentSession`); await sleep(300); ok(await on(`return window.state.newTask && !${line(some[0])} && $('sessionTitle').textContent === '新任务'`), 'E5 the answer got lost, the service has deleted it: it does not stay on the page'); await on(`window.lose = ''; return 1`);

    await begin(); const level = (await threads()).length;
    await press(chip('permission')); await until("return all('#threadChips .steward-chip-menu').some(seen)"); await press('.steward-chip-menu [data-permission-mode="plan"]');
    await on(`$('secondFolderLine').querySelector('[data-folder-action="add"]').click(); return 1`); await until("return window.asked.includes('folder')"); await sleep(300);
    ok(await count() === 0 && (await threads()).length === level && await on("return !window.state.currentSession && document.querySelector('#threadChips [data-chip=permission]').dataset.level === 'plan'"), 'E6 cancelling the native picker leaves the choice on the page');

    const before = (await threads()).length; await fx.request('POST', '/api/config', { newLook: false }); await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return document.documentElement.dataset.look !== 'next' && Boolean(window.state.currentSession)`); await openOld(); await press('#newSessionBtn'); await until(`return window.state.currentSession?.id !== '${old}'`);
    ok((await threads()).length === before + 1 && await on(`return Boolean(window.state.currentSession)`), 'D5 the page of today makes a thread at once');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
