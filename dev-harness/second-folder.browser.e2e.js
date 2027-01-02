#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// A second folder for a thread, as a person gives it (plan 171, 多1): real server, real browser, real mouse, a scripted model. Only the folder window of
// Windows is played (lib/pick-folder-preload.js). Every button is pressed where it is drawn.
//   P1 the window of the thread's own folder has the way in, then the window of Windows, one line under the input box; the window says for which thread and that files may be changed
//   P2 the model hears of the folder and writes there; one press makes it read only: the next write is refused and the file stays
//   P3 what it means stands on the page, also that a command is not held; changes are allowed again only through the window
//   P4 another thread has none of it; coming back the line is there again, after a reload too; taken away it is gone
//   P5 a folder that is not possible says why; one that vanishes is said, and the thread goes on
//   P6 both languages, 1280 and 375 wide: nothing sticks out
//   P8 on the start page the press makes a thread: it goes again when the window was closed and nothing was written or chosen for it
//   P7 the line stays true while the page stays open: writing is switched off in the settings, the own folder moves into the second one, on this page and
//      from elsewhere; what the line says is what the file tools do; Claude Code is named in every thread whose own folder lies in the read only one
// 判定行:`SECOND FOLDER BROWSER E2E: ALL PASS`。SECOND_FOLDER_OUT=<folder> keeps a picture of every step.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('SECOND FOLDER BROWSER'), { ok } = runner, q = JSON.stringify;

(async () => {
  let fx = null, more = '', pickFile = '';
  const threads = {}, sent = [], serverEnv = {}, plan = { writes: '' };
  const picks = (pick, wait = 0) => fs.writeFileSync(pickFile, q({ pick, wait })), windows = () => (fs.existsSync(pickFile + '.log') ? fs.readFileSync(pickFile + '.log', 'utf8').trim().split('\n').map(row => JSON.parse(row)) : []);
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-second-folder-', width: 1280, height: 900, serverEnv, config: { newLook: false, stewardEnabledV1: false, uiMode: 'pro', semanticRetrievalV1: false, permissionMode: 'acceptEdits', useClaudeCode: true },   // P7: what it says about Claude Code, to who uses it
      beforeServe(f) {
        fs.mkdirSync(more = path.join(f.root, 'Kunden', '素材库'), { recursive: true }); fs.writeFileSync(path.join(more, 'logo.txt'), 'logo');
        fs.mkdirSync(path.join(more, '.ruyi', 'skills', 'marke'), { recursive: true }); fs.writeFileSync(path.join(more, '.ruyi', 'skills', 'marke', 'SKILL.md'), '---\nname: marke\ndescription: Markenregeln\n---\nBlau.\n');
        pickFile = path.join(f.root, 'pick.json'); picks(more);
        Object.assign(serverEnv, { RUYI_TEST_PICK_FILE: pickFile, NODE_OPTIONS: '--require=' + q(path.join(__dirname, 'lib', 'pick-folder-preload.js').replace(/\\/g, '/')) });
      },
      async prepare(f) { for (const name of ['Angebot', 'Anderes']) threads[name] = (await f.request('POST', '/api/sessions', { title: name, cwd: f.work })).json?.session?.id; ok(Boolean(threads.Angebot && threads.Anderes), 'P0 两条线程'); },
      provider(ctx) {
        if (!ctx.body.tools?.length) { ctx.text('Titel'); return ctx.stop(); }
        sent.push(ctx.body);
        const asked = ctx.messages.findLastIndex(row => row.role === 'user'), answers = ctx.messages.slice(asked).filter(row => row.role === 'tool');
        if (plan.writes && !answers.length) return ctx.toolCall('file_write', { path: path.join(more, plan.writes), content: 'from the model' }, 'call_' + sent.length);
        ctx.text('好。'); return ctx.stop();
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 200) => fx.waitForEval(expr, n);
    let shots = 0; const shot = async name => { if (process.env.SECOND_FOLDER_OUT) { await sleep(400); fs.writeFileSync(path.join(process.env.SECOND_FOLDER_OUT, String(++shots).padStart(2, '0') + '-' + name + '.png'), await fx.screenshot()); } };
    const press = async (what, expr) => {
      const place = await until(`(() => { const node = ${expr}; if (!node || node.disabled || !node.checkVisibility()) return null; node.scrollIntoView({ block: 'nearest' }); const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
        return box.width > 4 && box.height > 4 && hit && (hit === node || node.contains(hit)) ? { x, y } : null; })()`, 100);
      if (!place) { ok(false, `「${what}」按不到`); throw Error('not pressable: ' + what); }
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: place.x, y: place.y, button: 'left', clickCount: 1 });
    };
    const button = (host, word) => `[...document.querySelectorAll('${host} button')].find(node => node.textContent.trim().startsWith(${q(word)}))`;
    const line = word => until(`(() => { const node = document.querySelector('#secondFolderLine .folder-name'); const words = node?.getAttribute('aria-label'); return node?.checkVisibility() && words?.includes(${q(word)}) ? words : null; })()`);
    const noLine = () => until(`document.querySelector('#secondFolderLine .current') && document.querySelector('#secondFolderLine .folder-add') && !document.querySelector('#secondFolderLine .folder-extra') ? 1 : null`);
    const open = async name => { await press('线程 ' + name, `document.querySelector('#railList [data-session-id="${threads[name]}"] .steward-board-thread-title')`); return until(`window.state.currentSession?.id === '${threads[name]}' && !window.state.openingThread ? 1 : null`); };
    const toast = word => until(`[...document.querySelectorAll('.toast')].some(node => node.textContent.includes(${q(word)})) ? 1 : null`);
    const add = () => press('＋ 文件夹', `document.querySelector('#secondFolderLine .folder-add')`);
    const details = () => press('文件夹菜单', `document.querySelector('#secondFolderLine .folder-name')`);
    const send = async text => { const before = sent.length; await ev(`(() => { const input = document.getElementById('promptInput'); input.value = ${q(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await press('发送', `document.getElementById('sendBtn')`); await until(`window.state.running || window.state.currentSession?.messages?.length ? 1 : null`);
      for (let i = 0; i < 200 && (sent.length === before || !/"role":"assistant"/.test(q((await fx.request('GET', '/api/sessions/' + threads.Angebot)).json?.session?.messages?.at(-1) || {}))); i++) await sleep(100); return sent.slice(before); };
    const settled = () => until(`document.querySelector('#sendBtn') && !document.body.classList.contains('running') && !window.state.streaming ? 1 : null`);
    const fits = () => ev(`(() => { const line = document.getElementById('secondFolderLine').getBoundingClientRect(), box = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(); return line.left >= 0 && line.right <= innerWidth && line.top >= box.bottom && line.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; })()`);
    const saved = name => (fs.existsSync(path.join(more, name)) ? fs.readFileSync(path.join(more, name), 'utf8') : null);
    await fx.setLens('classic'); await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`);

    /* ── P1 ── */
    await open('Angebot'); ok(Boolean(await noLine()), 'P1.1 工作文件夹和添加按钮一直在'); await press('文件夹', `document.querySelector('#secondFolderLine .current')`); await until(`document.querySelector('.wp-pop') ? 1 : null`); await shot('menu'); await press('文件夹', `document.querySelector('#secondFolderLine .current')`);
    await add(); const first = await line('素材库'); ok(first.includes('可以改') && await fits(), 'P1.2 选好以后有文件夹按钮：' + first); await shot('added');
    ok(windows().length === 1 && windows()[0].title.includes('Angebot') && windows()[0].title.includes('可以改'), 'P1.3 窗口写明给哪条线程、能改文件：' + q(windows())); ok(await fits(), 'P1.4 它在输入框下面，没有伸出去');

    await fx.request('GET', '/api/skills?cwd=' + encodeURIComponent(fx.work) + '&sessionId=' + threads.Angebot);   // the first list after a start waits for the check of what this computer can do: not in the window's time
    await press('技能库', `document.getElementById('skillBtn')`); const listed = await until(`[...document.querySelectorAll('#skillList .sk-row, #skillList > *')].find(node => node.textContent.includes('marke') && node.textContent.includes('附加文件夹'))?.textContent || null`); ok(Boolean(listed), 'P1.5 技能库里有那边的技能，写明来自第二个文件夹'); await shot('skill-library'); await press('关闭', `document.querySelector('#skillModal [data-close-modal]')`);

    /* ── P2 ── */
    plan.writes = 'neu.txt'; let bodies = await send('写一份'); ok(saved('neu.txt') === 'from the model', 'P2.1 模型在那里写了文件，没有停下来问'); ok(bodies.length > 0 && q(bodies[0].messages).includes('附加文件夹：') && q(bodies[0].messages).includes('素材库'), 'P2.2 请求里写着第二个文件夹');
    await settled(); await details(); await press('改成只看', button('.popover', '改成只看')); const read = await line('素材库」只看'); ok(Boolean(read) && !read.includes('可以改'), 'P2.3 按一下就是只看：' + read); await shot('read-only');
    plan.writes = 'zwei.txt'; bodies = await send('再写一份'); ok(saved('zwei.txt') === null && /只看/.test(q(bodies.at(-1).messages.at(-1))), 'P2.4 再写就被拒，文件没有出现：' + q(bodies.at(-1)?.messages.at(-1)).slice(0, 200)); plan.writes = '';

    /* ── P3 ── */
    await settled(); await details(); const means = await until(`document.querySelector('.popover .wp-pop')?.textContent`); ok(means.includes('命令和连接器不受文件夹限制') && means.includes('不能一键撤销') && means.includes('复制出来的线程') && means.includes('CLAUDE.md'), 'P3.1 写明管不住什么：' + means.slice(0, 200)); await shot('what-it-means');
    await press('允许修改', button('.popover', '允许修改')); const again = await toast('加了 1 个文件夹'); ok(Boolean(await line('可以改')) && windows().length === 2, `P3.2 再允许改，要在窗口里再选一次（${windows().length}, ${Boolean(again)}, ${await ev(`document.getElementById('toastTray').innerText`)}）`);
    const forged = await fx.request('POST', '/api/session/second-folder', { sessionId: threads.Anderes, action: 'read_only', path: more, edit: true }); ok(forged.status === 409 && !forged.json.folder, 'P3.3 请求里带路径，什么都不给');

    /* ── P4 ── */
    await open('Anderes'); ok(Boolean(await noLine()), 'P4.1 另一条线程没有它'); await open('Angebot'); ok(Boolean(await line('素材库')), 'P4.2 回来还在'); await fx.reload(); await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); await open('Angebot'); ok(Boolean(await line('可以改')), 'P4.3 刷新以后也在');
    const extra = path.join(path.dirname(more), '简报'); fs.mkdirSync(extra);
    picks([more, extra]); await add(); ok(Boolean(await toast('加了 2 个文件夹')), 'P4.4 加好了会说一声'); await until(`document.querySelectorAll('#secondFolderLine .folder-extra').length === 2 ? 1 : null`);
    ok(await ev(`document.querySelectorAll('#secondFolderLine .folder-extra').length === 2`), 'P4.4 多选保留原来的文件夹，重复的只算一次');
    const keyboard = () => until(`document.activeElement?.dataset.folderAction || null`), pressed = `(() => { const node = document.querySelector('#secondFolderLine .folder-remove'); node.focus(); return node; })()`;
    await press('拿掉一个', pressed);
    await until(`document.querySelectorAll('#secondFolderLine .folder-extra').length === 1`); ok(String(await keyboard()).startsWith('remove:') && String(await keyboard()).includes('简报'), 'P4.4 键盘停在下一个的 × 上：' + await keyboard());
    ok(Boolean(await line('简报')), 'P4.4 只拿掉第一个');
    await press('拿掉另一个', pressed); ok(Boolean(await noLine()), 'P4.4 工作文件夹和添加按钮还在'); ok(await keyboard() === 'add', 'P4.4 都拿掉了，键盘停在「＋ 文件夹」上');

    picks(more, 1500); await add(); await open('Anderes'); ok(Boolean(await toast('线程「Angebot」现在也能用')) && Boolean(await noLine()), 'P4.5 窗口开着时换了线程：写明给了哪一条，这一条没有'); await open('Angebot'); await line('可以改'); await details(); await press('拿掉', button('.popover', '拿掉')); await noLine();

    /* ── P5 ── */
    picks(fx.work); await add(); ok(Boolean(await toast('本来就在线程自己的文件夹里')) && Boolean(await noLine()), 'P5.1 不能加的写明原因'); await shot('refused'); picks(null); await add(); await sleep(2500); ok(Boolean(await noLine()), 'P5.2 关掉窗口：什么都没变');
    picks(more); await add(); await line('可以改'); fs.renameSync(more, more + '-weg'); await open('Anderes'); await open('Angebot'); ok(Boolean(await line('找不到了')), 'P5.3 文件夹不见了：写明'); await shot('gone'); bodies = await send('你好'); ok(bodies.length > 0 && !q(bodies.at(-1).messages.at(-1)).includes('附加文件夹：'), 'P5.4 线程照常能用');

    await ev(`import('/js/i18n.js').then(words => words.setLocale('en-US'))`); ok(Boolean(await line('is gone')), 'P5.5 换了语言，这一行跟着换'); await ev(`import('/js/i18n.js').then(words => words.setLocale('zh-CN'))`); await line('找不到了'); fs.renameSync(more + '-weg', more);   // only now: a line that is read again in between would rightly say it is back

    /* ── P7 ── */
    const move = cwd => fx.request('PATCH', '/api/sessions/' + threads.Angebot, { cwd });
    await open('Anderes'); await open('Angebot'); await line('可以改'); const server = async () => (await fx.request('GET', '/api/session/second-folder?sessionId=' + threads.Angebot)).json.folder, inner = path.join(more, 'entwurf'); fs.mkdirSync(inner);
    const row = at => ({ path: at, read: true, write: true, execute: true }), list = async (...rows) => { await fx.request('POST', '/api/config', { workspaces: rows }); await fx.reload(); await until(`window.state?.config?.workspaces?.length === ${rows.length} && document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); await open('Angebot'); };
    await list(row(fx.work), row(more)); await line('可以改');
    const tick = () => ev(`(() => { const row = [...document.querySelectorAll('#workspacePermList .ws-perm-row')].find(node => node.textContent.includes('素材库')), box = row.querySelectorAll('input')[1]; box.click(); return box.checked; })()`);
    await ev(`document.getElementById('openSettingsBtn').click()`); await until(`document.querySelectorAll('#workspacePermList .ws-perm-row').length === 2 ? 1 : null`); ok(await tick() === false, 'P7.1 在设置里关掉「写」'); const off = await until(`document.getElementById('secondFolderLine').textContent.includes('设置里关了写') ? document.getElementById('secondFolderLine').textContent : null`);
    ok(Boolean(off) && !(await server()).edit, 'P7.1 这一行马上跟着改：' + off); await shot('write-off'); await list(row(fx.work)); await line('可以改');
    // The picker of the page: from now on the own folder lies in the read only one.
    await details(); await press('改成只看', button('.popover', '改成只看')); await line('素材库」只看'); picks(inner); await press('文件夹', `document.getElementById('workspacePicker')`); await press('浏览', `document.querySelector('.wp-pop .wp-pop-browse')`);
    const within = await line('里面别的地方，改文件的工具都不能动'); ok(Boolean(within) && (await server()).held === true && await fits(), 'P7.2 自己的文件夹换到里面：马上写明，没有伸出去：' + within); await shot('own-inside');
    ok(!within.includes('Claude Code'), 'P7.2 Claude Code 的助手一样管得住，这一行不再把它除外');
    // Another page saves the settings; this one is not touched and not reloaded.
    const written = async write => fx.request('POST', '/api/config', { workspaces: [{ path: more, read: true, write, execute: true }] });
    await written(false); ok(Boolean(await line('里面别的地方')), 'P7.2 仍然写明'); await move(fx.work); ok(Boolean(await line('设置里关了写')), 'P7.11 设置里关着写'); await written(true); ok(Boolean(await line('素材库」只看')), 'P7.11 别的页面打开「写」：这一行跟着改');
    await written(false); ok(Boolean(await line('设置里关了写')), 'P7.12 别的页面关掉「写」：这一行跟着改'); await written(true); await line('素材库」只看'); await fx.request('POST', '/api/config', { workspaces: [] }); await move(inner); await line('里面别的地方');
    plan.writes = 'vertrag.txt'; await send('写在旁边'); const refused = saved('vertrag.txt'); await settled(); plan.writes = path.join('entwurf', 'text.txt'); await send('写在自己的文件夹'); ok(refused === null && saved(path.join('entwurf', 'text.txt')) === 'from the model', 'P7.3 旁边写不了，自己的文件夹能写'); plan.writes = ''; await settled(); ok(Boolean(await line('里面别的地方')), 'P7.4 又做了两轮，这一行没变');
    // Somebody else moves it, nobody touches this page; and another page takes the folder away.
    await move(more); ok(Boolean(await line('现在就是工作文件夹')), 'P7.5 别处把它换成同一个文件夹：写明'); await move(fx.work); ok(Boolean(await line('素材库」只看')), 'P7.6 换回来：又是只看');
    const claude = await fx.request('PATCH', '/api/sessions/' + threads.Angebot, { cwd: inner, engineRoute: { engine: 'claude', model: 'fake' } }); ok(claude.status === 200, 'P7.7 改用 Claude Code'); await fx.reload(); await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); await open('Angebot'); const said = await line('里面别的地方，改文件的工具都不能动'); ok(Boolean(said) && !said.includes('Claude Code') && await fits(), 'P7.8 用 Claude Code 的线程写的一样：' + said); await shot('own-inside-claude');
    await fx.request('POST', '/api/config', { useClaudeCode: false }); await fx.reload();
    await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); await open('Angebot');
    ok(await ev(`document.documentElement.dataset.claudeCode === 'off'`) && Boolean(await line('里面别的地方')), 'P7.8b 关掉开关，已有线程仍提示只看限制');
    await move(fx.work); await line('素材库」只看'); await details(); ok(Boolean(await until(`document.querySelector('.popover .wp-pop')?.textContent.includes('不会互相等') ? 1 : null`)), 'P7.9 几条 Claude Code 线程不会互相等，也写明'); await shot('claude-means');
    await fx.request('POST', '/api/session/second-folder', { sessionId: threads.Angebot, action: 'remove' }); ok(Boolean(await noLine()) && !(await ev(`document.querySelector('.popover .wp-pop')?.isConnected ? 1 : 0`)), 'P7.10 另一个页面拿掉了：这一行和打开的说明都没了');
    await fx.request('PATCH', '/api/sessions/' + threads.Angebot, { engineRoute: { engine: 'openai', providerId: (await ev(`window.state.config.providers[0].id`)) } }); picks(more); await fx.reload(); await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); await open('Angebot'); await add(); await line('可以改');

    /* ── P6 ── */
    await fx.request('POST', '/api/config', { useClaudeCode: true });
    for (const [n, locale, width, word, means] of [[1, 'en-US', 1280, 'can edit files', 'What this means'], [2, 'zh-CN', 375, '可以改', '这是什么意思'], [3, 'en-US', 375, 'can edit files', 'What this means']]) {
      ok((await fx.request('POST', '/api/config', { locale })).status === 200, `P6.${n} ${locale}, ${width}`); await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: width < 500 ? 2 : 1, mobile: false }); await fx.reload(); await until(`window.state?.config?.configSchema && document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`);
      if (await ev(`window.state.currentSession?.id !== '${threads.Angebot}'`)) await ev(`document.querySelector('#railList [data-session-id="${threads.Angebot}"] .steward-board-thread-title').click()`);
      ok(Boolean(await line(word)) && await fits(), `P6.${n} the line stands there and nothing sticks out`); await shot(`${locale}-${width}`); await details(); await until(`document.querySelector('.popover .wp-pop') ? 1 : null`); await shot(`${locale}-${width}-means`);
      ok(await ev(`(() => { const box = document.querySelector('.popover').getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight; })()`), `P6.${n} the explanation fits as well`); ok(!(await ev(`document.querySelector('.popover').textContent + document.getElementById('secondFolderLine').textContent`)).match(/secondFolder\.|\{\{/), `P6.${n} no key without words`);
    }
    await fx.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await press('+', `document.getElementById('composerMoreBtn')`); await until(`document.querySelector('.composer-more-pop') ? 1 : null`); await shot('narrow-menu-en'); ok(Boolean(await ev(`${button('.composer-more-pop', 'Add folders')} ? 1 : 0`)), 'P6.4 on a narrow page it is behind the +');
    await fx.request('POST', '/api/session/second-folder', { sessionId: threads.Angebot, action: 'read_only' }); await fx.request('PATCH', '/api/sessions/' + threads.Angebot, { cwd: inner, engineRoute: { engine: 'claude', model: 'fake' } }); await fx.reload(); await until(`document.querySelector('#railList [data-session-id="${threads.Angebot}"]') ? 1 : null`); if (await ev(`window.state.currentSession?.id !== '${threads.Angebot}'`)) await ev(`document.querySelector('#railList [data-session-id="${threads.Angebot}"] .steward-board-thread-title').click()`);
    ok(Boolean(await line('File tools change nothing else in it')) && await fits(), 'P6.5 the longest line fits on a narrow page'); await shot('en-US-375-own-inside');
    /* ── P8 ── */
    const all = async () => (await fx.request('GET', '/api/sessions')).json.sessions.map(row => row.id), now = () => ev(`window.state.currentSession?.id || ''`), typed = text => ev(`(() => { const input = document.getElementById('promptInput'); input.value = ${q(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const startPage = async () => { for (const id of await all()) await fx.request('DELETE', '/api/sessions/' + id); await fx.reload(); await until(`window.state?.config?.configSchema && !window.state.currentSession && document.querySelector('#secondFolderLine .folder-add')?.checkVisibility() ? 1 : null`); };
    const closed = async (during = async () => {}) => { const before = windows().length; picks(null, 1200); await add(); for (let i = 0; i < 100 && windows().length === before; i++) await sleep(50); const made = await now(); await during(made); await sleep(2500); return { made, left: await all(), now: await now() }; };
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await fx.request('POST', '/api/config', { locale: 'zh-CN' }); await startPage();
    const nothing = await closed(); ok(Boolean(nothing.made) && !nothing.left.length && !nothing.now, 'P8.1 起始页按「＋ 文件夹」又关掉窗口：不留空线程 ' + q(nothing)); await shot('start-closed');
    const again8 = await closed(); ok(Boolean(again8.made) && again8.made !== nothing.made && !again8.left.length, 'P8.1 再来一次也一样');
    const words = await closed(() => typed('Entwurf')); ok(words.left.join() === words.made && words.now === words.made && await ev(`document.getElementById('promptInput').value`) === 'Entwurf', 'P8.2 窗口开着时写了字：线程和字都留着 ' + q(words)); await typed(''); await startPage();
    const chosen = await closed(id => fx.request('PATCH', '/api/sessions/' + id, { permissionMode: 'plan' })); ok(chosen.left.join() === chosen.made, 'P8.3 给它选过别的：线程留着 ' + q(chosen)); await startPage();
    picks(await ev('window.state.config.defaultWorkspace')); await add(); ok(Boolean(await toast('本来就在线程自己的文件夹里')) && Boolean(await until('window.state.currentSession ? null : 1')) && !(await all()).length, 'P8.4 选的文件夹不能加：写明原因，也不留空线程');
    picks(extra); await add(); ok(Boolean(await line('可以改')) && (await all()).length === 1, 'P8.5 选了文件夹：线程留着');
    ok(fx.exceptions.length === 0, `P9 页面没有报错（got ${q(fx.exceptions).slice(0, 300)}）`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); if (fx && process.env.SECOND_FOLDER_OUT) fs.writeFileSync(path.join(process.env.SECOND_FOLDER_OUT, '99-failure.png'), await fx.screenshot().catch(() => Buffer.alloc(0))); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
