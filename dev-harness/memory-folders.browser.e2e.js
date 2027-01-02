#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// The notes of a project with several folders, as a person clicks it (3.4): real server, real browser, real mouse. Every button is
// pressed where it is drawn, so one that is covered, cut off or invisible is a failure.
//   F1 a conversation in a new folder: one line above the input box; "use another project's memory" shows the projects with their places
//   F2 chosen: the line says so, the library has the notes, and a note written here goes to that project; the line about it is over once a message goes out
//   F3 the library says whose notes these are, for good: the way out (separate, take along), the way in (use another project's)
//   F4 the library follows the thread; notes on both sides: how many move, which look alike, which cannot be read; then put together
//   F6 the menu of the project in both looks, at 360 px and with the keyboard alone; delete all its memories: what is asked is what happens,
//      also when a note comes in or the thread is changed meanwhile
//   F5 whoever just sends a message is not asked again in that folder; an old conversation in a folder that never was asked is not disturbed
// What the server does with each choice: unit/memory-projects.test.js, unit/memory-projects-sealed.test.js.
// 判定行:`MEMORY FOLDERS BROWSER E2E: ALL PASS`。MEMORY_FOLDERS_OUT=<folder> keeps a picture of every step.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), maker = require('./lib/sealed-data-maker');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('MEMORY FOLDERS BROWSER'), { ok } = runner, q = JSON.stringify;

(async () => {
  let fx = null;
  const at = {}, threads = {};
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-memory-folders-', width: 1500, height: 950, config: { newLook: false, stewardEnabledV1: false, uiMode: 'pro', semanticRetrievalV1: false },
      beforeServe(f) {
        for (const name of ['Kunde A', 'neu', 'Zweig', 'alt', 'leer']) fs.mkdirSync(at[name] = path.join(f.root, 'Projekte', name), { recursive: true });
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, ...Object.values(at)].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async prepare(f) {
        const save = async (name, id, description, body = 'Text ' + id) => (await f.request('POST', '/api/memory', { memory: { id, scope: 'project', name: id, description, type: 'convention', body }, cwd: at[name] })).json;
        const made = [await save('Kunde A', 'preise', '报价一律保留两位小数，用欧元'), await save('Kunde A', 'ton', '写信用正式的称呼'), await save('Zweig', 'betraege', '报价一律保留两位小数，用欧元'), await save('Zweig', 'ablage', '文件放在 Ausgang 里'), await save('Zweig', 'geheim', '以前加密过的一条')];
        // One note in the form of the withdrawn encryption: nobody can read it, and it has to be said before anything moves.
        const note = made[4].memory.file, key = path.basename(path.dirname(note)); fs.writeFileSync(note, maker.chunked(fs.readFileSync(note, 'utf8'), { purpose: 'memory', scopeId: 'project:' + key, recordId: 'memory:geheim' })); f.sealed = { note, bytes: fs.readFileSync(note) };
        for (const name of Object.keys(at)) threads[name] = (await f.request('POST', '/api/sessions', { title: 'In ' + name, cwd: at[name] })).json?.session?.id;
        threads.leer2 = (await f.request('POST', '/api/sessions', { title: 'Noch in leer', cwd: at.leer })).json?.session?.id;
        await f.request('POST', '/api/chat/stream', { sessionId: threads.alt, message: '早就在这里聊了', cwd: at.alt }, 60000);
        ok(made.every(row => row?.ok) && Object.values(threads).every(Boolean), 'F0 两个项目各有记忆，每个文件夹都有线程');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n), text = id => ev(`(document.getElementById('${id}').checkVisibility() && document.getElementById('${id}').textContent) || ''`);
    let shots = 0; const shot = async name => { if (process.env.MEMORY_FOLDERS_OUT) { await sleep(350); fs.writeFileSync(path.join(process.env.MEMORY_FOLDERS_OUT, String(++shots).padStart(2, '0') + '-' + name + '.png'), await fx.screenshot()); } };
    // Presses what is drawn: scrolls it into view, looks what really lies at its middle, then the mouse.
    const press = async (what, expr) => {
      const place = await until(`(() => { const node = ${expr}; if (!node || node.disabled || !node.checkVisibility()) return null; node.scrollIntoView({ block: 'nearest' }); const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
        return box.width > 4 && box.height > 4 && hit && (hit === node || node.contains(hit)) ? { x, y } : null; })()`, 100);
      if (!place) { ok(false, `「${what}」按不到`); throw Error('not pressable: ' + what); }
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: place.x, y: place.y, button: 'left', clickCount: 1 });
    };
    const button = (host, word) => `[...document.querySelectorAll('${host} button')].find(node => node.textContent.trim().startsWith(${q(word)}))`, project = name => `[...document.querySelectorAll('.wp-fav-main')].find(node => node.textContent.includes(${q(name)}))`;
    const open = async name => { await press('线程 ' + name, `document.querySelector('#railList [data-session-id="${threads[name]}"] .steward-board-thread-title')`); return until(`window.state.currentSession?.id === '${threads[name]}' ? 1 : null`); };
    const line = word => until(`(() => { const node = document.getElementById('memoryFolderLine'); return node.checkVisibility() && node.textContent.includes(${q(word)}) ? node.textContent : null; })()`), noLine = () => until(`document.getElementById('memoryFolderLine').checkVisibility() ? null : 1`);
    const library = names => until(`(() => { const rows = [...document.querySelectorAll('#memoryToolboxList .memory-card')].map(node => node.textContent); return rows.length === ${names.length} && ${q(names)}.every(name => rows.some(row => row.includes(name))) ? 1 : null; })()`);
    const kept = async name => (await fx.request('GET', '/api/memory?cwd=' + encodeURIComponent(at[name]))).json?.memories?.filter(row => row.scope === 'project').map(row => row.id).sort() || [], same = (a, b) => q(a) === q(b);

    const send = async () => { await ev(`(() => { const input = document.getElementById('promptInput'); input.value = '你好'; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await press('发送', `document.getElementById('sendBtn')`); await until(`window.state.currentSession.messages.some(row => row.role === 'assistant') ? 1 : null`); };
    const quiet = async () => { await until(`performance.getEntriesByType('resource').some(row => row.name.includes('/api/memory/folder?') && row.name.includes(window.state.currentSession.id) && row.responseEnd) ? 1 : null`); await sleep(150); return ev(`!document.getElementById('memoryFolderLine').checkVisibility()`); };   // the answer has come, and it draws nothing

    await fx.setLens('classic'); await until(`document.querySelector('#railList [data-session-id="${threads.neu}"]') ? 1 : null`);

    /* ── F1 ── */
    await open('neu'); ok(Boolean(await line('新文件夹，记忆从零开始')), 'F1.1 新文件夹：输入框上方有一行'); await shot('new-folder');
    ok(await ev(`(() => { const a = document.getElementById('memoryFolderLine').getBoundingClientRect(), b = document.getElementById('promptInput').getBoundingClientRect(); return a.bottom <= b.top + 1 && a.left >= 0 && a.right <= innerWidth; })()`), 'F1.2 它在输入框上面，没有盖住它，也没有出界');
    await press('用另一个项目的记忆', button('#memoryFolderLine', '用另一个项目的记忆')); await until(`${project('Kunde A')} ? 1 : null`); await shot('projects');
    const rows = await ev(`[...document.querySelectorAll('.wp-fav-main')].map(node => node.textContent)`); ok(rows.length === 2 && rows.some(row => row.includes('Kunde A') && row.includes(at['Kunde A']) && row.includes('2 条')) && rows.some(row => row.includes('Zweig')), `F1.3 名字、条数和位置一起写（got ${q(rows)}）`);

    /* ── F2 ── */
    await press('Kunde A', project('Kunde A')); ok(Boolean(await line('这个文件夹现在用「Kunde A」的记忆')), 'F2.1 选了：那一行写明用谁的'); ok(same(await kept('neu'), ['preise', 'ton']), 'F2.2 服务端：这里就是那个项目的两条');
    await press('记忆页', `document.querySelector('[data-tab="memory"]')`); ok(Boolean(await library(['preise', 'ton'])), 'F2.3 记忆库里是那个项目的两条'); await shot('joined');
    await press('新建', `document.getElementById('memoryToolboxAddBtn')`); await until(`document.querySelector('.modal-backdrop:not(.hidden) textarea') ? 1 : null`);
    await ev(`(() => { const modal = [...document.querySelectorAll('.modal-backdrop:not(.hidden) .modal')].at(-1), put = (node, value) => { node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); }; put(modal.querySelector('input[type="text"], input:not([type])'), 'Aus neu'); put([...modal.querySelectorAll('textarea')].at(-1), '在新文件夹里记的'); return true; })()`); await shot('write');
    await press('保存', `[...document.querySelectorAll('.modal-backdrop:not(.hidden) .modal-foot button')].find(node => node.textContent.trim() === '保存')`); ok(Boolean(await library(['preise', 'ton', 'Aus neu'])) && (await kept('Kunde A')).length === 3, 'F2.4 在这里新建的一条进了那个项目');
    const stale = await fx.request('POST', '/api/memory', { memory: { scope: 'project', name: 'Alt', body: 'Text' }, cwd: at.neu, projectKey: 'f'.repeat(16) }); ok(stale.status === 409 && (await kept('neu')).length === 3, `F2.4b 新建时说的项目已经不是这个文件夹的：不存（got ${stale.status}）`);
    const taken = await fx.request('POST', '/api/memory/migrate', { id: 'betraege', fromKey: path.basename(path.dirname(fx.sealed.note)), cwd: at.neu, sessionId: threads.neu, projectKey: 'f'.repeat(16) }); ok(taken.status === 409 && taken.json?.error?.code === 'memory.folder_moved' && (await kept('Zweig')).length === 2, `F2.4c 搬别的项目的记忆也一样：不搬（got ${taken.status}）`);
    await send(); ok(Boolean(await noLine()), 'F2.5 发出一句话，那一行就收起'); await fx.reload(); await open('neu'); ok(await quiet(), 'F2.6 重新打开也不再问');

    const heading = name => until("document.querySelector('#memoryFolderPanel h4')?.textContent.includes(" + q(name) + ") ? document.getElementById('memoryFolderPanel').textContent : null");
    const menu = () => press('项目操作', "document.querySelector('#memoryFolderPanel summary')");
    /* ── F3 ── */
    await press('记忆页', `document.querySelector('[data-tab="memory"]')`); await library(['preise', 'ton', 'Aus neu']); const panel = await heading('Kunde A'); ok(panel.includes('「Kunde A」') && panel.includes('2 个文件夹'), `F3.1 记忆页一直写着用谁的、几个文件夹共用（got ${q(panel)}）`); await shot('library');
    await menu(); await press('分开', button('#memoryFolderPanel', '把当前文件夹分开')); const ask = await until(`document.querySelector('.modal-backdrop:not(.hidden) .modal')?.textContent`); await shot('separate'); ok(ask.includes('在这个文件夹里记的有 1 条') && ask.includes('这段对话已经看过'), `F3.2 分开前写明几条是在这里记的（got ${q(ask).slice(0, 160)}）`);
    await press('带走', button('.modal-backdrop:not(.hidden)', '带走')); ok(Boolean(await library(['Aus neu'])) && same(await kept('Kunde A'), ['preise', 'ton']), 'F3.3 带走的那条在这里，另外两条留在原项目'); ok(Boolean(await heading('「neu」')), 'F3.4 分开以后，进去的路还在'); await shot('separated');

    /* ── F4 ── */
    await fx.resize(1500, 420); await ev(`document.getElementById('memoryOtherList').scrollIntoView()`); await open('Zweig'); ok(Boolean(await library(['betraege', 'ablage'])) && Boolean(await heading('「Zweig」')) && await ev(`(box => box.top >= 0 && box.bottom <= innerHeight)(document.querySelector('#threadMemory h4').getBoundingClientRect())`), 'F4.0 换一条线程，开着的记忆页跟着换，从最上面看起（4.0：最上面是这条线程用的记忆，项目名称在它下面）'); await fx.resize(1500, 950); await menu(); await press('合并', button('#memoryFolderPanel', '和另一个项目合在一起')); await press('Kunde A', project('Kunde A')); const before = await until(`document.querySelector('.modal-backdrop:not(.hidden) .modal')?.textContent`); await shot('merge');
    ok(before.includes('2 条记忆会搬进「Kunde A」') && before.includes('还有 1 条是加密的') && before.includes('有 1 对看着像') && before.includes('betraege') && before.includes('preise'), `F4.1 合并以前写明搬几条、哪条读不出、哪对像（got ${q(before).slice(0, 300)}）`);
    ok(same(await kept('Zweig'), ['ablage', 'betraege']), 'F4.2 还没点就什么都没搬'); await ev(`(() => { const select = document.querySelector('.modal-backdrop:not(.hidden) .modal select'); select.value = 'there'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await press('合在一起', button('.modal-backdrop:not(.hidden) .modal-foot', '合在一起')); ok(Boolean(await library(['preise', 'ton', 'ablage'])), 'F4.3 合在一起：三条，不要的那条没有搬'); await shot('merged');
    ok(same(await kept('Zweig'), ['ablage', 'preise', 'ton']) && same(await kept('Kunde A'), ['ablage', 'preise', 'ton']) && fs.readFileSync(fx.sealed.note).equals(fx.sealed.bytes), 'F4.4 两个文件夹看到的一样，读不出的那条原样没动'); ok((await heading('Kunde A')).includes('2 个文件夹'), 'F4.5 记忆页写着两个文件夹共用');

    /* ── F5 ── */
    await open('leer'); ok(Boolean(await line('新文件夹，记忆从零开始')), 'F5.1 又一个新文件夹：问一次'); await send(); ok(Boolean(await noLine()), 'F5.2 直接发消息就是不用'); await open('leer2'); ok(await quiet(), 'F5.3 同一个文件夹的另一条线程不再问');
    await open('alt'); ok(await quiet(), 'F5.4 早就在用的文件夹不打扰');

    /* ── F6 ── */
    const focused = () => ev(`document.activeElement === document.querySelector('#memoryFolderPanel summary')`), sees = expr => until(expr + ' ? 1 : null');
    const question = `document.querySelector('.memory-project-question')`, danger = button('.modal-backdrop:not(.hidden) .modal-foot', '删除'), says = word => sees(`document.getElementById('toastTray').textContent.includes(${q(word)})`);
    const switched = name => ev(`document.querySelector('#railList [data-session-id="${threads[name]}"] .steward-board-thread-title').click()`);   // with a question open no mouse gets there; a notification does
    const clear = async () => { await menu(); await press('删除全部', button('#memoryFolderPanel', '删除这个项目的全部记忆')); return until(question + '?.textContent'); };
    await open('neu'); await library(['Aus neu']); await heading('「neu」');
    for (const next of [false, true]) {   // both looks of the page, a window of 360 px, the keyboard alone
      await ev(`import('/js/look.js').then(look => { look.applyLook(${next}); return true; })`); await fx.resize(360, 780);
      if (!await ev(`(box => box.width > 200 && box.left >= 0 && box.right <= innerWidth)(document.getElementById('tab-memory').getBoundingClientRect())`)) for (const [what, node] of next ? [['成果', `document.getElementById('lookResultBtn')`], ['过程', `document.getElementById('lookProcessBtn')`], ['记忆', `document.querySelector('#toolPane [data-tab="memory"]')`]] : [['右栏', `document.getElementById('toggleToolsBtn')`]]) await press(what, node);   // the new look has no room for 过程 in so narrow a window before the side is open
      await sleep(400); ok(await ev(`(() => { const other = document.querySelector('#memoryOtherList details'); return !!other && !other.open && other.textContent.includes('Kunde A'); })()`), `F6.1 其他项目合在一个收起的列表里（新界面 ${next}）`);
      await ev(`document.querySelector('#memoryFolderPanel summary').focus()`); await fx.enter(); ok(Boolean(await sees(`document.querySelector('#memoryFolderPanel details')?.open`)), 'F6.2 回车打开项目操作');
      ok(await ev(`[...document.querySelectorAll('#memoryFolderPanel h4, #memoryFolderPanel .memory-project-path, #memoryFolderPanel button')].every(node => { const box = node.getBoundingClientRect(); return box.width > 0 && box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1; })`), 'F6.3 360 像素宽也放得下名字、路径和操作'); await shot('narrow');
      await fx.key('ArrowDown', { keyCode: 40 }); await fx.enter(); ok(Boolean(await sees(`document.activeElement.matches('.memory-project-question input')`)), 'F6.4 方向键走到「给项目改名」，回车打开，光标在名字里');
      await fx.escape(); ok(Boolean(await sees(`!${question}`)) && await focused(), 'F6.5 退出以后键盘回到菜单上'); await fx.resize(1500, 950);
    }
    await ev(`import('/js/look.js').then(look => { look.applyLook(false); return true; })`); await sleep(300);
    await menu(); await press('改名', button('#memoryFolderPanel', '给项目改名')); await sees(`document.activeElement.matches('.memory-project-question input')`);
    await ev(`document.activeElement.select()`); await fx.cdp.send('Input.insertText', { text: '新名称' }); await fx.enter(); ok(Boolean(await heading('新名称')) && await focused(), 'F6.6 回车保存项目名称，键盘还在菜单上');
    const asks = await clear(); ok(asks === '会删除「新名称」现在的 1 条记忆，还有管家为这个项目记下的内容。删除后找不回来。项目名称、文件夹和里面的文件、全局记忆都不动。', `F6.7 问的话（got ${q(asks)}）`); await shot('delete');
    await press('取消', button('.modal-backdrop:not(.hidden) .modal-foot', '取消')); ok((await kept('neu')).length === 1, 'F6.8 取消后还在');
    await clear(); await fx.request('POST', '/api/memory', { memory: { id: 'nach', scope: 'project', name: 'nach', body: 'Text' }, cwd: at.neu }); await press('删除', danger); ok(Boolean(await says('现在 2 条')) && (await kept('neu')).length === 2 && Boolean(await library(['Aus neu', 'nach'])), 'F6.9 问着的时候又记下一条：什么都没删，页面换成现在的');
    await clear(); await switched('alt'); ok(Boolean(await sees(`!${question}`)) && (await kept('neu')).length === 2, 'F6.10 问着的时候换了线程：不再问，什么都没删');
    // The thread is changed between the click and the answer of the server: the project of the question goes, not the one on the screen.
    await open('neu'); await heading('新名称'); await clear(); const caught = new Promise(resolve => fx.cdp.on('Fetch.requestPaused', resolve)); await fx.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/memory/folder' }] }); await press('删除', danger);
    const held = await caught; await switched('Zweig'); await heading('Kunde A'); await fx.cdp.send('Fetch.continueRequest', { requestId: held.requestId }); await fx.cdp.send('Fetch.disable');
    ok(Boolean(await says('已删除「新名称」的 2 条记忆')) && (await kept('neu')).length === 0 && (await kept('Zweig')).length === 3 && Boolean(await heading('Kunde A')) && Boolean(await library(['preise', 'ton', 'ablage'])), 'F6.11 点了以后才换线程：删的是问的那个项目，页面上是现在这条线程的');
    // Two folders and one note nobody can read: it is counted, said, and goes too.
    const both = await clear(); ok(both.includes('「Kunde A」现在的 4 条') && both.includes('其中 1 条现在读不出来，也会删除') && both.includes('2 个文件夹共用'), `F6.12 读不出的那条也数进去、也说（got ${q(both)}）`); await press('删除', danger);
    ok(Boolean(await library([])) && (await kept('Kunde A')).length === 0 && !fs.existsSync(fx.sealed.note) && (await heading('Kunde A')).includes('2 个文件夹') && fs.existsSync(at.Zweig), 'F6.13 两个文件夹的都没有了，名字和文件夹还在');
    await open('neu'); await heading('新名称'); ok(await quiet(), 'F6.14 清空过的项目不说成「新文件夹」');
    ok(fx.exceptions.length === 0, `F9 页面没有报错（got ${q(fx.exceptions).slice(0, 300)}）`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); if (fx && process.env.MEMORY_FOLDERS_OUT) fs.writeFileSync(path.join(process.env.MEMORY_FOLDERS_OUT, '99-failure.png'), await fx.screenshot().catch(() => Buffer.alloc(0))); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
