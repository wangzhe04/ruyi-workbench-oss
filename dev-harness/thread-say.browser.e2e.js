#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 对一条线程说话,两个视角同一个入口、同一份草稿(155 §3.2 第 4 条)。真浏览器;服务端那一半在 thread-say.e2e.js。
//   D 草稿:工作台里写了一半、带了附件,管家右栏打开同一条线程就接着写;反过来也一样;别的线程各是各的;刷新还在。
//   C 右栏发话:空闲、在跑都能带附件;没有递进去时说清原因,话和附件都还在框里。
//   W 工作台的快照旧了也不会错:它其实在跑 → 话变成插话,没有回合被顶掉;它在等批准 → 话和附件回到框里;它在等回答 → 就是回答。
// 判定行:`THREAD SAY BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('THREAD SAY BROWSER');
const { ok } = runner;

(async () => {
  let fx = null;
  const a = { title: '你开的' }, b = { title: '管家开的' }, held = new Map();
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-thread-say-', width: 1500, height: 950, config: { permissionMode: 'default', stewardThreadBriefV1: false, uiMode: 'pro', questionTimeoutMs: 120000, permissionTimeoutMs: 120000 },
      beforeServe(f) {
        for (const [i, thread] of [a, b].entries()) { thread.cwd = path.join(f.root, 'folder-' + i); fs.mkdirSync(thread.cwd); }
        fs.writeFileSync(path.join(f.root, '说明.txt'), '附件里的字'); fs.writeFileSync(path.join(f.root, '第二份.txt'), '另一份');
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, a.cwd, b.cwd].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        config.providers.push({ ...config.providers[0], id: 'gone', label: 'Gone' });
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async provider(c) {
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = JSON.stringify(asked?.content || ''), tools = c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool');
        const word = /慢-\w+/.exec(last)?.[0];
        if (word) { await new Promise(go => held.set(word, go)); c.text('慢慢做完了。'); return c.stop(); }
        if (/问我/.test(last) && !tools) return c.toolCall('request_user_input', { questions: [{ id: 'plan', header: '走哪条', question: '走 A 还是走 B?', answerMode: 'single', options: [{ id: 'a', label: '走 A' }, { id: 'b', label: '走 B' }], allowOther: true }] }, 'call_q');
        if (/要批准/.test(last) && !tools) return c.toolCall('file_write', { path: 'asked.txt', content: 'x' }, 'call_p');
        c.text('记下了。'); c.stop();
      },
      async prepare(f) {
        a.id = (await f.request('POST', '/api/sessions', { title: a.title, cwd: a.cwd })).json?.session?.id;
        await f.request('POST', '/api/chat/stream', { sessionId: a.id, message: '先打个招呼', cwd: a.cwd }, 60000);
        const made = await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: b.title, cwd: b.cwd, brief: { userText: '先打个招呼' } } } }, 60000);
        b.id = made.json?.result?.sessionId;
        ok(Boolean(a.id && b.id), 'T0 两条线程:你开的、管家开的');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n), q = JSON.stringify;
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);
    const read = async id => (await fx.request('GET', `/api/sessions/${id}?view=transcript`)).json;
    const eventually = async (look, n = 200) => { for (let i = 0; i < n; i++) { const value = await look(); if (value) return value; await sleep(50); } return null; };
    const channel = (id, want) => eventually(async () => { const s = await read(id); return (s?.relay?.channel || 'turn') === want && (want !== 'turn' || s.resumable?.live !== true) ? s : null; });
    const said = async (id, text) => (await read(id)).session.messages.filter(m => m.role === 'user' && String(m.content).includes(text));
    const kills = () => { const dir = path.join(fx.home, 'logs'); return (fs.existsSync(dir) ? fs.readdirSync(dir).flatMap(file => fs.readFileSync(path.join(dir, file), 'utf8').split('\n')) : []).filter(line => line.includes('"turn_kill"')).length; };
    const row = thread => `document.querySelector('#railList [data-session-id="${thread.id}"] .steward-board-thread-title')`;
    const bench = async thread => { await fx.setLens('classic'); await until(`${row(thread)} ? 1 : null`); if (await ev(`window.state.currentSession?.id !== '${thread.id}'`)) await ev(`${row(thread)}.click(), true`); return until(`window.state.currentSession?.id === '${thread.id}' ? 1 : null`); };
    const column = async thread => { await fx.setLens('steward'); await until(`${row(thread)} ? 1 : null`); await ev(`${row(thread)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}' ? 1 : null`); };
    const type = (box, text) => ev(`(() => { const n = document.getElementById('${box}'); n.value = ${q(text)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const pick = async (input, ...names) => { const { root } = await fx.cdp.send('DOM.getDocument', {}), { nodeId } = await fx.cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + input }); await fx.cdp.send('DOM.setFileInputFiles', { nodeId, files: names.map(name => path.join(fx.root, name)) }); };
    const at = { bench: { box: 'promptInput', tray: 'attachmentTray', file: 'fileInput' }, column: { box: 'stewardDrawerInput', tray: 'stewardDrawerAttachTray', file: 'stewardDrawerFile' } };
    const holds = place => ev(`({ text: document.getElementById('${place.box}').value, files: [...document.querySelectorAll('#${place.tray} .attachment-pill:not(.uploading)')].map(n => n.firstElementChild.textContent.split(' · ')[0]) })`);
    const holdsNow = async (place, text, files) => { let now; const good = await eventually(async () => { now = await holds(place); return now.text === text && q(now.files) === q(files); }, 100); return [Boolean(good), now]; };
    const note = () => ev(`document.getElementById('stewardDrawerNote').textContent.trim()`), toasts = () => ev(`[...document.querySelectorAll('#toastTray .toast')].map(n => n.textContent)`);
    const press = id => ev(`document.getElementById('${id}').click(), true`);

    /* ── D 草稿 ── */
    ok(Boolean(await bench(a)), 'D0 工作台开着甲');
    await type(at.bench.box, '写了一半'); await pick(at.bench.file, '说明.txt');
    let [good, now] = await holdsNow(at.bench, '写了一半', ['说明.txt']);
    ok(good, `D1 前提:工作台里半句话和一个附件(got ${q(now)})`);
    await column(a); [good, now] = await holdsNow(at.column, '写了一半', ['说明.txt']);
    ok(good, `D2 右栏打开同一条:半句话和附件都在(got ${q(now)})`);
    if (process.env.THREAD_SAY_OUT) { await sleep(400); fs.writeFileSync(path.join(process.env.THREAD_SAY_OUT, 'column-draft.png'), await fx.screenshot()); }
    await type(at.column.box, '写了一半,在右栏补完'); await pick(at.column.file, '第二份.txt');
    [good, now] = await holdsNow(at.column, '写了一半,在右栏补完', ['说明.txt', '第二份.txt']);
    ok(good, `D3 右栏接着写、再带一个附件(got ${q(now)})`);
    await column(b); [good, now] = await holdsNow(at.column, '', []);
    ok(good, `D4 换到另一条线程:框是空的(got ${q(now)})`);
    await type(at.column.box, '写给管家那条的');
    await bench(a); [good, now] = await holdsNow(at.bench, '写了一半,在右栏补完', ['说明.txt', '第二份.txt']);
    ok(good, `D5 回到工作台:右栏补的字和附件都在(got ${q(now)})`);
    await ev(`document.querySelector('#attachmentTray .attach-x').click(), true`);
    await bench(b); [good, now] = await holdsNow(at.bench, '写给管家那条的', []);
    ok(good, `D6 工作台打开管家那条:右栏里给它写的字在(got ${q(now)})`);
    await column(a); [good, now] = await holdsNow(at.column, '写了一半,在右栏补完', ['第二份.txt']);
    ok(good, `D7 工作台里拿掉的附件,右栏里也没了(got ${q(now)})`);
    await ev('(window.__old = 1, location.reload(), true)'); await until(`window.__old ? null : (window.state && window.state.config && document.getElementById('railList') ? 1 : null)`); await sleep(500);
    await column(a);
    ok(Boolean(await until(`document.getElementById('stewardDrawerInput').value === '写了一半,在右栏补完' ? 1 : null`)), `D8 刷新之后,字还在(got ${q((await holds(at.column)).text)})`);

    /* ── C 右栏发话 ── */
    await pick(at.column.file, '说明.txt'); await holdsNow(at.column, '写了一半,在右栏补完', ['说明.txt']);
    await press('stewardDrawerSendBtn');
    [good, now] = await holdsNow(at.column, '', []);
    const first = await eventually(async () => (await said(a.id, '在右栏补完'))[0]);
    ok(good && await note() === zh['stewardShell.drawer.sent'] && first?.attachments?.[0]?.name === '说明.txt' && first.meta?.origin === undefined, `C1 空闲:话和附件都到了,框清空了(got ${q([now, await note(), first?.attachments?.map(x => x.name), first?.meta])})`);
    await channel(a.id, 'turn'); await bench(a); [good, now] = await holdsNow(at.bench, '', []);
    ok(good, `C2 右栏发出去的,工作台里也不再是草稿(got ${q(now)})`);
    await column(a); const quiet = kills();
    await type(at.column.box, '慢-c'); await press('stewardDrawerSendBtn'); await eventually(() => held.has('慢-c'));
    await type(at.column.box, '中途补一句'); await pick(at.column.file, '第二份.txt'); await holdsNow(at.column, '中途补一句', ['第二份.txt']);
    await press('stewardDrawerSendBtn'); [good, now] = await holdsNow(at.column, '', []);
    ok(good && await note() === zh['stewardShell.drawer.steered'], `C3 在跑:插话也能带附件(got ${q([now, await note()])})`);
    held.get('慢-c')(); await channel(a.id, 'turn');
    const steered = (await said(a.id, '中途补一句'))[0];
    ok(steered?.steered === true && steered.attachments?.[0]?.name === '第二份.txt' && kills() === quiet, `C3b 它进了那一回合,没有回合被顶掉(got ${q([steered?.steered, steered?.attachments?.map(x => x.name), kills() - quiet])})`);
    const listed = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).providers;
    await fx.request('PATCH', '/api/sessions/' + a.id, { engineRoute: { engine: 'openai', providerId: 'gone', model: 'fake-model' } });
    await fx.request('POST', '/api/config', { providers: listed.filter(p => p.id !== 'gone') });
    await type(at.column.box, '这句递不进去'); await pick(at.column.file, '说明.txt'); await holdsNow(at.column, '这句递不进去', ['说明.txt']);
    await press('stewardDrawerSendBtn');
    await eventually(async () => (await note()).startsWith(zh['error.code.threadNotStarted']), 100);
    [good, now] = await holdsNow(at.column, '这句递不进去', ['说明.txt']);
    ok(good && (await note()).startsWith(zh['error.code.threadNotStarted']) && !(await said(a.id, '这句递不进去')).length, `C4 没有递进去:说清楚,话和附件都还在(got ${q([now, await note()])})`);
    await fx.request('POST', '/api/config', { providers: listed });
    await fx.request('PATCH', '/api/sessions/' + a.id, { engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' } });
    await ev(`document.querySelector('#stewardDrawerAttachTray .attach-x').click(), true`); await type(at.column.box, '');

    /* ── W 工作台,手上的快照是旧的 ── */
    // 从别处起一个回合;页面随后按「它空着」画。
    const stale = async (text, files = []) => { await type(at.bench.box, text); if (files.length) { await pick(at.bench.file, ...files); await holdsNow(at.bench, text, files); } await ev(`(window.state.sessionRelay = null, document.getElementById('sendBtn').textContent, document.getElementById('sendBtn').click(), true)`); };
    const elsewhere = message => fx.request('POST', '/api/chat/say', { sessionId: a.id, message, whenIdle: 'run' });
    await bench(a); await sleep(300);

    await elsewhere('慢-w'); await eventually(() => held.has('慢-w')); await channel(a.id, 'steer');
    // 按钮的样子也按快照画:它以为空着时才是「发送」。
    await ev(`(window.state.sessionRelay = null, document.getElementById('promptInput').dispatchEvent(new Event('input', { bubbles: true })), true)`);
    await stale('工作台里补的一句');
    [good, now] = await holdsNow(at.bench, '', []);
    ok(good && Boolean(await until(`[...document.querySelectorAll('#messages [data-steered="true"], #messages .narrative-steer')].some(n => n.textContent.includes('工作台里补的一句')) ? 1 : null`)), `W1 它其实在跑:这句话画成插话,框清空了(got ${q(now)})`);
    ok(await until(`window.state.streaming ? null : 1`) && !await ev(`[...document.querySelectorAll('#messages .message.user:not([data-steered])')].some(n => n.textContent.includes('工作台里补的一句'))`), 'W1b 为它先画的那个回合撤掉了');
    held.get('慢-w')(); await channel(a.id, 'turn');
    ok((await said(a.id, '工作台里补的一句'))[0]?.steered === true && kills() === quiet, `W1c 线程里它是那一回合的插话,没有回合被顶掉(多了 ${kills() - quiet} 次)`);

    await bench(b); await bench(a); await sleep(300);
    await elsewhere('做一件要批准的事'); await channel(a.id, 'permission');
    await ev(`document.querySelectorAll('.modal-backdrop:not(.hidden) .modal-head button').forEach(b => b.click()), true`);
    await stale('可以,做吧', ['说明.txt']);
    await eventually(async () => (await toasts()).some(text => text.includes(zh['error.code.threadWaitsPermission'])), 100);
    [good, now] = await holdsNow(at.bench, '可以,做吧', ['说明.txt']);
    const pending = (await fx.request('GET', '/api/interventions?sessionId=' + a.id)).json?.pending || [];
    ok(good && (await toasts()).some(text => text.includes(zh['error.code.threadWaitsPermission'])) && pending.length === 1, `W2 它在等批准:话和附件回到框里,申请原样等着(got ${q([now, await toasts(), pending.length])})`);
    await fx.request('POST', '/api/permission/decision', { requestId: pending[0]?.id, behavior: 'deny' }); await channel(a.id, 'turn');
    await ev(`document.querySelector('#attachmentTray .attach-x').click(), true`); await type(at.bench.box, '');

    await elsewhere('问我一件事'); await channel(a.id, 'answer'); await sleep(300);
    const asked = (await read(a.id)).session.messages.filter(m => m.role === 'user').length;
    await stale('走 A'); await channel(a.id, 'turn');
    [good, now] = await holdsNow(at.bench, '', []);
    const after = (await read(a.id)).session.messages;
    ok(good && after.filter(m => m.role === 'user').length === asked && JSON.stringify(after.at(-1)).includes('走 A'), `W3 它在等回答:工作台里打的字就是回答(got ${q([now, JSON.stringify(after.at(-1)).slice(0, 200)])})`);
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${JSON.stringify(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { for (const go of held.values()) go(); if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
