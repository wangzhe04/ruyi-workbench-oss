#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// Undo in the second folder of a thread, as a person sees it (plan 171, multi 3): real server, real browser, real mouse, real commands, a scripted model.
// Only the folder window of Windows is played (lib/pick-folder-preload.js).
//   U1 a command changes files in both folders: the card names them, one is taken back with its button, then the whole turn
//   U2 "What this means" says what can be undone, and that nothing is recorded while the folder is only for reading
//   U3 another thread works in the second folder: the card says where, and the own folder can still be undone
//   U4 the folder is given in the middle of a turn: the card says that its files were not recorded
//   U6 the person writes in the second folder while a command works in the own one: the card says that nobody can tell, the undo of the whole turn leaves these
//      files alone, and each has a button of its own that asks in other words
//   U5 the sentences in both languages, 1280 and 375 wide: nothing sticks out
// The rules: unit/second-folder-undo.test.js.
// 判定行:`SECOND FOLDER UNDO BROWSER E2E: ALL PASS`。SECOND_FOLDER_OUT=<folder> keeps a picture of every step.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('SECOND FOLDER UNDO BROWSER'), { ok } = runner, q = JSON.stringify;

(async () => {
  let fx = null, more = '', pickFile = '', flags = '';
  const threads = {}, serverEnv = {}, plan = {}, flag = name => path.join(flags, name), there = name => fs.existsSync(flag(name)), raise = name => fs.writeFileSync(flag(name), '1');
  const wait = async (what, look) => { for (let i = 0; i < 600; i++) { if (look()) return; await sleep(50); } throw Error('never: ' + what); };
  const store = (at, text) => `fs.writeFileSync(${q(at)},${q(text)});`, command = code => ['script_run', { language: 'node', code: `const fs=require('fs');${code}`, timeoutMs: 60000 }];
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-second-undo-', width: 1280, height: 900, serverEnv, config: { newLook: false, stewardEnabledV1: false, uiMode: 'pro', semanticRetrievalV1: false, permissionMode: 'bypass', toolLoadingMode: 'full' },
      beforeServe(f) {
        fs.mkdirSync(more = path.join(f.root, 'Kunden', '素材库'), { recursive: true }); fs.mkdirSync(flags = path.join(f.root, 'flags'));
        for (const dir of [f.work, more]) for (const name of ['a.js', 'b.js']) fs.writeFileSync(path.join(dir, name), 'old');
        pickFile = path.join(f.root, 'pick.json'); fs.writeFileSync(pickFile, q({ pick: more }));
        Object.assign(serverEnv, { RUYI_TEST_PICK_FILE: pickFile, NODE_OPTIONS: '--require=' + q(path.join(__dirname, 'lib', 'pick-folder-preload.js').replace(/\\/g, '/')) });
      },
      async prepare(f) { for (const [name, cwd] of [['Angebot', f.work], ['Bilder', more], ['Neu', f.work], ['Selbst', f.work], ['Teil', f.work]]) threads[name] = (await f.request('POST', '/api/sessions', { title: name, cwd })).json?.session?.id; },
      async provider(ctx) {
        if (!ctx.body.tools?.length) { ctx.text('Titel'); return ctx.stop(); }
        const asked = ctx.messages.findLastIndex(row => row.role === 'user' && /代码 (\w+)/.test(q(row.content))), mark = /代码 (\w+)/.exec(q(ctx.messages[asked]?.content))?.[1];
        const step = plan[mark]?.[ctx.messages.slice(asked).filter(row => row.role === 'tool').length];
        if (!step) { ctx.text('好。'); return ctx.stop(); }
        raise(mark + '-asked'); if (step.after) await wait(mark, step.after);
        return ctx.toolCall(...step.call, 'call_' + Date.now());
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 200) => fx.waitForEval(expr, n), text = (dir, name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null);
    let shots = 0; const shot = async name => { if (process.env.SECOND_FOLDER_OUT) { await sleep(400); fs.writeFileSync(path.join(process.env.SECOND_FOLDER_OUT, String(++shots).padStart(2, '0') + '-' + name + '.png'), await fx.screenshot()); } };
    const press = async (what, expr) => {
      const place = await until(`(() => { const node = ${expr}; if (!node || node.disabled || !node.checkVisibility()) return null; node.scrollIntoView({ block: 'center' }); const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
        return box.width > 4 && box.height > 4 && hit && (hit === node || node.contains(hit)) ? { x, y } : null; })()`, 100);
      if (!place) { ok(false, `「${what}」按不到`); throw Error('not pressable: ' + what); }
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: place.x, y: place.y, button: 'left', clickCount: 1 });
    };
    const button = (host, word) => `[...document.querySelectorAll('${host} button')].find(node => node.textContent.trim().startsWith(${q(word)}))`;
    const line = word => until(`(() => { const node = document.querySelector('#secondFolderLine .folder-name'); const words = node?.getAttribute('aria-label'); return node?.checkVisibility() && words?.includes(${q(word)}) ? words : null; })()`);
    const shown = name => until(`window.state?.config?.configSchema && document.querySelector('#railList [data-session-id="${threads[name]}"]') ? 1 : null`);
    const open = async name => { await shown(name); if (await ev(`window.state.currentSession?.id !== '${threads[name]}'`)) await ev(`document.querySelector('#railList [data-session-id="${threads[name]}"] .steward-board-thread-title').click()`); return until(`window.state.currentSession?.id === '${threads[name]}' && !window.state.openingThread ? 1 : null`); };
    const add = () => press('＋ 文件夹', `document.querySelector('#secondFolderLine .folder-add')`);
    const details = () => press('文件夹菜单', `document.querySelector('#secondFolderLine .folder-name')`);
    const say = async words => { await ev(`(() => { const input = document.getElementById('promptInput'); input.value = ${q(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await press('发送', `document.getElementById('sendBtn')`); };
    const settled = () => until(`document.querySelector('#sendBtn') && !document.body.classList.contains('running') && !window.state.streaming ? 1 : null`, 600);
    const CARD = `[...document.querySelectorAll('#messages .turn-summary')].at(-1)`, card = word => until(`(() => { const node = ${CARD}; return node && node.textContent.includes(${q(word)}) ? node.textContent : null; })()`, 600);
    const row = at => `[...(${CARD}?.querySelectorAll('.turn-summary-file') || [])].find(node => node.dataset.path.toLowerCase() === ${q(at.toLowerCase())})`, confirm = () => press('确认', `document.querySelector('.confirm-panel [data-confirm=ok]')`);
    // Every sentence below the files, whole and inside the card and the page.
    const fits = () => ev(`(() => { const host = ${CARD}; host.scrollIntoView({ block: 'center' }); const box = host.getBoundingClientRect(); return [...host.querySelectorAll('.turn-summary-warn')].every(node => { const at = node.getBoundingClientRect(); return at.height > 8 && at.left >= box.left - 1 && at.right <= box.right + 1 && node.scrollWidth <= node.clientWidth + 1; }) && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`);
    await fx.setLens('classic');

    /* ── U1 ── */
    await open('Angebot'); await add(); await line('可以改');
    plan.eins = [{ call: command(store('a.js', 'new') + store(path.join(more, 'a.js'), 'new') + store(path.join(more, 'neu.js'), 'new') + `fs.rmSync(${q(path.join(more, 'b.js'))});`) }];
    await say('修改代码 eins'); await settled(); await card('neu.js'); await shot('both-folders');
    ok(await ev(`[${[[fx.work, 'a.js'], [more, 'a.js'], [more, 'b.js'], [more, 'neu.js']].map(([dir, name]) => row(path.join(dir, name))).join(',')}].every(node => node?.querySelector('button.ts-undo'))`), 'U1.1 两个文件夹里命令改的、新建的、删掉的都在清单里，每个都有「撤销」');
    ok(text(more, 'a.js') === 'new' && text(more, 'b.js') === null, 'U1.2 命令真的改了');
    await press('本轮变更', `${CARD}.querySelector('.ts-toggle')`); await shot('unfolded');   // four files are folded away at first
    await press('撤销 b.js', `${row(path.join(more, 'b.js'))}.querySelector('button.ts-undo')`); await confirm(); await until(`${row(path.join(more, 'b.js'))}.querySelector('.ts-undo.done') ? 1 : null`); ok(text(more, 'b.js') === 'old' && text(more, 'a.js') === 'new', 'U1.3 只撤一个文件：第二个文件夹里删掉的那个回来了，别的没动');
    await press('撤销整轮', `${CARD}.querySelector('button.ts-undo-all')`); await confirm(); await until(`[...${CARD}.querySelectorAll('.turn-summary-file')].every(node => node.querySelector('.ts-undo.done')) ? 1 : null`);
    ok(text(fx.work, 'a.js') === 'old' && text(more, 'a.js') === 'old' && text(more, 'neu.js') === null, 'U1.4 撤销整轮：两个文件夹都回到原样'); await shot('undone');

    /* ── U2 ── */
    await details(); const edit = await until(`document.querySelector('.popover .wp-pop')?.textContent`); ok(edit.includes('留了底的能一键撤销') && !edit.includes('不能一键撤销') && edit.includes('Git 忽略的文件') && edit.includes('dist、build、out、vendor、node_modules'), 'U2.1 写明能撤销什么、什么不列出：' + edit.slice(-260)); await shot('means');
    await press('改成只看', button('.popover', '改成只看')); await line('素材库」只看'); await details(); const read = await until(`document.querySelector('.popover .wp-pop')?.textContent`); ok(read.includes('不留底，也不能一键撤销'), 'U2.2 只看时写明不记也不能撤：' + read.slice(-160)); await shot('means-read');
    await press('允许修改', button('.popover', '允许修改')); await line('可以改');

    /* ── U3 ── */
    plan.zwei = [{ call: command(store('a.js', 'new') + store(path.join(more, 'a.js'), 'new')), after: () => there('drei-done') }]; plan.drei = [{ call: command(store('b.js', 'of the other thread') + store(flag('drei-done'), '1')), after: () => there('zwei-asked') }];
    await say('修改代码 zwei'); await wait('the turn has begun', () => there('zwei-asked'));
    void fx.request('POST', '/api/chat/stream', { sessionId: threads.Bilder, cwd: more, message: '修改代码 drei' }); await settled(); const beside = await card('可能也改了「素材库」'); await shot('beside');
    ok(Boolean(beside) && await fits(), 'U3.1 写明在哪个文件夹里分不清：' + String(beside).slice(-120));
    ok(await ev(`Boolean(${row(path.join(fx.work, 'a.js'))}?.querySelector('button.ts-undo')) && !${row(path.join(more, 'a.js'))}?.querySelector('button.ts-undo') && !${row(path.join(more, 'b.js'))}`), 'U3.2 自己的文件夹照样能撤，那边的不给');
    await press('撤销整轮', `${CARD}.querySelector('button.ts-undo-all')`); await confirm(); await until(`${row(path.join(fx.work, 'a.js'))}.querySelector('.ts-undo.done') ? 1 : null`); ok(text(fx.work, 'a.js') === 'old' && text(more, 'a.js') === 'new' && text(more, 'b.js') === 'of the other thread', 'U3.3 撤销没有动别的线程的文件');

    /* ── U4 ── */
    await open('Neu'); plan.vier = [{ call: command(store(path.join(more, 'a.js'), 'later')), after: () => there('given') }];
    await say('修改代码 vier'); await wait('the turn has begun', () => there('vier-asked')); const given = await fx.request('POST', '/api/session/second-folder', { sessionId: threads.Neu, action: 'add' }); ok(given.json?.folder?.edit === true, 'U4.1 跑到一半加上文件夹'); raise('given'); await settled();
    const late = await card('「素材库」里的文件没有在开始前全部留底'); ok(Boolean(late) && await fits(), 'U4.2 写明没记全：' + String(late).slice(-100)); await shot('not-recorded');

    /* ── U6 ── */
    fs.writeFileSync(path.join(fx.work, 'a.js'), 'old'); for (const name of ['a.js', 'b.js']) fs.writeFileSync(path.join(more, name), 'old');
    await fx.request('POST', '/api/session/second-folder', { sessionId: threads.Selbst, action: 'add' }); await open('Selbst'); await line('可以改');
    plan.sechs = [{ call: command(store('a.js', 'new')), after: () => there('person-wrote') }]; await say('修改代码 sechs'); await wait('the turn has begun', () => there('sechs-asked'));
    fs.writeFileSync(path.join(more, 'b.js'), 'of the person'); fs.writeFileSync(path.join(more, 'mein.md'), 'a page of the person'); raise('person-wrote'); await settled();
    const mine = await card('看不出是这一轮改的'); await shot('of-the-person'); ok(Boolean(mine) && mine.includes('素材库/b.js') && mine.includes('素材库/mein.md') && await fits(), 'U6.1 写明哪些文件看不出是谁改的：' + String(mine).slice(-140));
    await press('撤销整轮', `${CARD}.querySelector('button.ts-undo-all')`); await confirm(); await until(`${row(path.join(fx.work, 'a.js'))}.querySelector('.ts-undo.done') ? 1 : null`); await shot('whole-turn');
    ok(text(fx.work, 'a.js') === 'old' && text(more, 'b.js') === 'of the person' && text(more, 'mein.md') === 'a page of the person', 'U6.2 撤销整轮：自己的文件夹回来了，用户写的还在');
    await press('撤销 b.js', `${row(path.join(more, 'b.js'))}.querySelector('button.ts-undo')`); const asks = await until(`document.querySelector('.confirm-panel')?.textContent`); await shot('asks'); ok(asks.includes('也可能是你改的') && asks.includes('另存一份'), 'U6.3 单独撤一个时说清楚：' + asks); await confirm();
    await until(`${row(path.join(more, 'b.js'))}.querySelector('.ts-undo.done') ? 1 : null`); ok(text(more, 'b.js') === 'old' && text(more, 'mein.md') === 'a page of the person', 'U6.4 只撤了那一个');

    /* ── U7 ── */
    // A subfolder cannot be added directly. Add it first, then switch the workspace to its parent.
    await open('Teil'); await until(`!document.querySelector('#secondFolderLine .folder-extra')`); await add(); await line('素材库」可以改');
    fs.writeFileSync(pickFile, q({ pick: path.dirname(more) }));
    await press('文件夹', `document.getElementById('workspacePicker')`); await press('浏览', `document.querySelector('.wp-pop .wp-pop-browse')`);
    ok(await until(`document.getElementById('workspacePicker').title === ${q(path.dirname(more))}`) && Boolean(await line('素材库」可以改')), 'U7.0 切到上一级后，第二个文件夹仍然可以改');
    plan.sieben = [{ call: command(store('./素材库/b.js', 'nested')) }];
    await say('修改代码 sieben'); await settled(); await card('b.js');
    ok(text(more, 'b.js') === 'nested', 'U7.1 用相对路径写入第二个文件夹');
    await press('撤销整轮', `${CARD}.querySelector('button.ts-undo-all')`); await confirm(); await until(`${row(path.join(more, 'b.js'))}.querySelector('.ts-undo.done') ? 1 : null`);
    ok(text(more, 'b.js') === 'old', 'U7.2 撤销整轮也恢复嵌套文件夹里用相对路径写入的文件');

    /* ── U5 ── */
    for (const [n, locale, width, words] of [[1, 'en-US', 1280, ['may have changed “素材库”', 'Not all files in “素材库”', 'nothing shows that the turn did it']], [2, 'zh-CN', 375, ['可能也改了「素材库」', '「素材库」里的文件没有在开始前全部留底', '看不出是这一轮改的']], [3, 'en-US', 375, ['may have changed “素材库”', 'Not all files in “素材库”', 'nothing shows that the turn did it']]]) {
      await fx.request('POST', '/api/config', { locale }); await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: width < 500 ? 2 : 1, mobile: false }); await fx.reload();
      for (const [i, name] of ['Angebot', 'Neu', 'Selbst'].entries()) { await open(name); ok(Boolean(await card(words[i])) && await fits(), `U5.${n} ${locale}, ${width}: ${name}`); await shot(`${locale}-${width}-${i}`); }
      ok(!/changes\.\w|\{\{/.test(await ev(`document.getElementById('messages').textContent`)), `U5.${n} no key without words`);
    }
    ok(fx.exceptions.length === 0, `U9 页面没有报错（got ${q(fx.exceptions).slice(0, 300)}）`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); if (fx && process.env.SECOND_FOLDER_OUT) fs.writeFileSync(path.join(process.env.SECOND_FOLDER_OUT, '99-failure.png'), await fx.screenshot().catch(() => Buffer.alloc(0))); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
