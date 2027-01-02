#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 「值得记住吗」那张卡在管家右栏里也看得到(155 §3.2)。真浏览器、真提议(模型调 workbench_memory_propose)。
//   M1 概览里在「它最后说」下面,过程里跟在最后一句后面,文件那两页不摆;换一条线程就没有。
//   M2 在右栏里存下:写进这条线程的项目,不是工作台此刻开着的那个;卡没了,工作台那边也没有了。
//   M3 线程又做完一轮、又有一张:不用重新打开就出现;忽略之后两边都没有。
// 判定行:`THREAD MEMORY BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('THREAD MEMORY BROWSER');
const { ok } = runner;
const memory = (name, body) => ({ name, description: name + '的时候用', type: 'convention', scope: 'project', body, reason: '用户说过' });

(async () => {
  let fx = null;
  const a = { title: '有记忆的' }, b = { title: '另一条' };
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-thread-memory-', width: 1500, height: 950, config: { newLook: false, permissionMode: 'auto', stewardThreadBriefV1: false, uiMode: 'pro' },
      beforeServe(f) {
        for (const [i, thread] of [a, b].entries()) { thread.cwd = path.join(f.root, 'folder-' + i); fs.mkdirSync(thread.cwd); }
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, a.cwd, b.cwd].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async provider(c) {
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = JSON.stringify(asked?.content || ''), done = c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool');
        const items = /头两条/.test(last) ? [memory('报价保留两位小数', '所有报价都保留两位小数。'), memory('文件名带日期', '交付的文件名以日期开头。')] : /第三条/.test(last) ? [memory('先说结论', '汇报先说结论。')] : null;
        if (items && !done) return c.toolCall('workbench_memory_propose', { items }, 'call_m');
        c.text('好的。'); c.stop();
      },
      async prepare(f) {
        const made = await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: a.title, cwd: a.cwd, brief: { userText: '请记住头两条' } } } }, 60000);
        a.id = made.json?.result?.sessionId;
        b.id = (await f.request('POST', '/api/sessions', { title: b.title, cwd: b.cwd })).json?.session?.id;
        await f.request('POST', '/api/chat/stream', { sessionId: b.id, message: '打个招呼', cwd: b.cwd }, 60000);
        for (let i = 0; i < 200 && !(await f.request('POST', '/api/memory/proposal', { sessionId: a.id, replay: true })).json?.proposalId; i++) await sleep(100);
        ok(Boolean(a.id && b.id), 'M0 管家开的那条提了两条记忆,另一条没有');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n), q = JSON.stringify;
    const row = thread => `document.querySelector('#railList [data-session-id="${thread.id}"] .steward-board-thread-title')`;
    const page = name => ev(`document.querySelector('#stewardDrawerPages [data-page="${name}"]').click(), true`);
    const open = async thread => { await fx.setLens('steward'); await until(`${row(thread)} ? 1 : null`); await ev(`${row(thread)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}' ? 1 : null`); };
    const bench = async thread => { await fx.setLens('classic'); await until(`${row(thread)} ? 1 : null`); await ev(`${row(thread)}.click(), true`); return until(`window.state.currentSession?.id === '${thread.id}' ? 1 : null`); };
    const card = `document.querySelector('#stewardDrawer .memory-proposal-card')`, seen = `(${card} && ${card}.getBoundingClientRect().width > 0 && ${card}.checkVisibility())`;
    const kept = async thread => (await fx.request('GET', '/api/memory?cwd=' + encodeURIComponent(thread.cwd))).json?.memories?.filter(m => m.scope === 'project').map(m => m.name).sort() || [];
    await bench(b);

    /* ── M1 ── */
    await open(a);
    ok(Boolean(await until(`${seen} ? 1 : null`)) && await ev(`${card}.querySelectorAll('.memory-proposal-item').length === 2 && ${card}.parentElement.previousElementSibling.id === 'stewardDrawerLastSay'`), 'M1.1 概览里,「它最后说」下面有这张卡,两条都在');
    if (process.env.THREAD_MEMORY_OUT) { await sleep(400); fs.writeFileSync(path.join(process.env.THREAD_MEMORY_OUT, 'column-memory.png'), await fx.screenshot()); }
    await page('process'); await until(`document.querySelector('#stewardProcessList [data-message-key]') ? 1 : null`);
    ok(await ev(`${seen} && ${card}.parentElement.previousElementSibling.id === 'stewardProcessList'`), 'M1.2 过程里,它跟在最后一句后面');
    await page('changes');
    ok(!await ev(seen), 'M1.3 「改动」页不摆');
    await open(b); await sleep(500);
    ok(!await ev(`Boolean(${card})`), 'M1.4 换到另一条线程:没有卡');

    /* ── M2 ── */
    await open(a); await until(`${seen} ? 1 : null`);
    await ev(`${card}.querySelectorAll('.memory-proposal-pick input')[1].click(), true`);
    await ev(`${card}.querySelector('.memory-proposal-actions .primary').click(), true`);
    ok(Boolean(await until(`${card} ? null : 1`)), 'M2.1 存下之后卡没了');
    const [here, there] = [await kept(a), await kept(b)];
    ok(q(here) === q(['报价保留两位小数']) && there.length === 0 && await ev(`window.state.currentSession.id === '${b.id}'`), `M2.2 只存了勾上的那条,写进这条线程的项目,不是工作台开着的那个(got ${q([here, there])})`);
    await bench(a); await sleep(600);
    ok(!await ev(`Boolean(document.querySelector('#messages .memory-proposal-card'))`), 'M2.3 工作台打开同一条线程:也没有卡了');

    /* ── M3 ── */
    await bench(b); await open(a);
    await fx.request('POST', '/api/chat/say', { sessionId: a.id, message: '请记住第三条', whenIdle: 'run' });
    ok(Boolean(await until(`${seen} && ${card}.textContent.includes('先说结论') ? 1 : null`, 500)), 'M3.1 又做完一轮:新的一张自己出现');
    // 工作台也开着同一条、同一张卡也摆着:在右栏里处理掉,工作台那张不能留着(再点只会「应用失败」)。
    const inBench = `document.querySelector('#messages .memory-proposal-card')`; await bench(a);
    ok(Boolean(await until(`${inBench} ? 1 : null`)), 'M3.1b 工作台打开同一条:同一张卡也在'); await open(a); await until(`${seen} ? 1 : null`);
    await ev(`${card}.querySelector('.memory-proposal-actions .mini:not(.primary)').click(), true`);
    await until(`${card} ? null : 1`); await sleep(400);
    ok((await fx.request('POST', '/api/memory/proposal', { sessionId: a.id, replay: true })).json?.proposal == null && q(await kept(a)) === q(['报价保留两位小数']), 'M3.2 忽略:没有存,也不再等着');
    ok(!await ev(`Boolean(${inBench})`), 'M3.3 工作台里那张同时没了');
    ok(fx.exceptions.length === 0, `M9 页面没有报错(got ${q(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
