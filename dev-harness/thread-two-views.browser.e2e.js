#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 155 §3.2「一条线程，一套逻辑」的成对测试。真浏览器。
//   同一件事由两条线程各做一遍:「你开的」与「管家开的」。每条线程再在两个视角里各看一遍:工作台右栏,与管家右栏的同名那一页。
//   T1 产物:同一份名单、同样的分组。  T2 改动:同样的回合、同样的文件与操作;「查看改动」画出同样的对比。
//   T3 在管家右栏里撤销一处:文件真的没了,工作台那边也看得见;人还在管家视角里。
//   允许不同的只有 DIFFERENCES 这几条(155 §3.3 有意保留的)。
// 判定行:`THREAD TWO VIEWS BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('THREAD TWO VIEWS BROWSER');
const { ok } = runner;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  let fx = null;
  const threads = { user: { title: '你开的' }, steward: { title: '管家开的' } };
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-two-views-', width: 1500, height: 950, config: { permissionMode: 'auto', stewardThreadBriefV1: false, uiMode: 'pro' },
      beforeServe(f) {
        for (const [who, thread] of Object.entries(threads)) { thread.cwd = path.join(f.root, 'folder-' + who); fs.mkdirSync(thread.cwd); }
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, ...Object.values(threads).map(thread => thread.cwd)].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async provider(c) {
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = JSON.stringify(asked?.content || '');
        const done = c.messages.slice(c.messages.lastIndexOf(asked)).filter(m => m.role === 'tool').length;
        const steps = /第二步/.test(last) ? [['report.md', '# 报告\n\n第二版\n'], ['extra.md', '补充\n']] : /第一步/.test(last) ? [['report.md', '# 报告\n\n第一版\n']] : [];
        if (done < steps.length) return c.toolCall('file_write', { path: steps[done][0], content: steps[done][1] }, 'call_' + done + '_' + c.messages.length);
        c.text(steps.length ? '**写好了**，在 `' + steps.at(-1)[0] + '`。' : '好。');
        c.stop();
      },
      async prepare(f) {
        threads.user.id = (await f.request('POST', '/api/sessions', { title: threads.user.title, cwd: threads.user.cwd })).json?.session?.id;
        for (const message of ['第一步：写报告', '第二步：改一版并补充']) await f.request('POST', '/api/chat/stream', { sessionId: threads.user.id, message, cwd: threads.user.cwd }, 60000);
        const made = await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: threads.steward.title, cwd: threads.steward.cwd, brief: { userText: '第一步：写报告' } } } }, 60000);
        threads.steward.id = made.json?.result?.sessionId || made.json?.sessionId;
        const settled = async (id, turn) => { for (let i = 0; i < 300; i++) { const s = (await f.request('GET', `/api/sessions/${id}?view=transcript`)).json; if (s?.session?.turnSeq >= turn && s.resumable?.live !== true && s.session.messages.some(m => m.role === 'assistant' && m.turnSeq === turn && m.turnSummary)) return s.session; await sleep(100); } return null; };
        ok(Boolean(threads.steward.id && await settled(threads.steward.id, 1)), `T0 管家开了一条线程并跑完第一步(got ${JSON.stringify(made.json).slice(0, 200)})`);
        await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: threads.steward.id, message: '第二步：改一版并补充' } } }, 60000);
        for (const thread of Object.values(threads)) thread.session = await settled(thread.id, 2);
        ok(Object.values(threads).every(thread => thread.session && fs.existsSync(path.join(thread.cwd, 'extra.md'))), 'T0b 两条线程都做完了同样的两步');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n);
    const row = id => `document.querySelector('#railList [data-session-id="${id}"] .steward-board-thread-title')`;
    const places = {
      workbench: {
        async open(thread) { await fx.setLens('classic'); await until(`${row(thread.id)} ? 1 : null`); await ev(`${row(thread.id)}.click(), true`); return until(`window.state.currentSession?.id === '${thread.id}' ? 1 : null`); },
        async page(name) { await ev(`document.querySelector('.tool-tabs [data-tab="${name}"]').click(), true`); },
        artifacts: '#artifactsList', changes: '#changesList', preview: '#changesPreview',
      },
      column: {
        async open(thread) { await fx.setLens('steward'); await until(`${row(thread.id)} ? 1 : null`); await ev(`${row(thread.id)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}' ? 1 : null`); },
        async page(name) { await ev(`document.querySelector('#stewardDrawerPages [data-page="${name}"]').click(), true`); },
        artifacts: '#stewardArtifactsList', changes: '#stewardChangesList', preview: '#stewardChangesPreview',
      },
    };
    const seen = host => `(() => { const n = document.querySelector('${host}'); return n && n.getBoundingClientRect().width > 0 && !/^(正在|加载|读取)/.test(n.textContent.trim()) ? n : null; })()`;
    const artifactRows = host => until(`(() => { const n = ${seen(host)}; if (!n || !n.querySelector('.artifact-row')) return null; return [...n.children].map(r => r.classList.contains('artifacts-turn-head') ? '# ' + r.textContent.trim() : r.querySelector('.artifact-name').textContent.trim()); })()`);
    const changeRows = host => until(`(() => { const n = ${seen(host)}; if (!n || !n.querySelector('.change-card')) return null; return [...n.querySelectorAll('.change-card')].map(c => [c.querySelector('.change-round-title').textContent.trim(), ...[...c.querySelectorAll('.change-row')].map(r => r.querySelector('.change-op').textContent.trim() + ' ' + r.querySelector('.change-name').textContent.trim() + ' ' + [...r.querySelectorAll('button')].map(b => b.textContent.trim()).join('/'))]); })()`);
    // 独立窗口在无头浏览器里也开得出来;这里要量的是就地那一份,把弹窗拦掉(用户的浏览器拦弹窗时走的正是这条)。
    await ev('(window.open = () => null, true)');
    const looked = {};
    for (const [who, thread] of Object.entries(threads)) for (const [where, place] of Object.entries(places)) {
      ok(Boolean(await place.open(thread)), `T1.0 ${who}/${where}:打开这条线程`);
      const at = looked[who + '/' + where] = {};
      await place.page('artifacts'); at.artifacts = await artifactRows(place.artifacts);
      await place.page('changes'); at.changes = await changeRows(place.changes);
      await ev(`document.querySelector('${place.changes} .change-view').click(), true`);
      at.diff = await until(`(() => { const box = document.querySelector('${place.preview}'); const lines = box && [...box.querySelectorAll('.cdiff-line')]; return lines && lines.length ? lines.map(l => l.textContent) : null; })()`);
    }
    const first = looked['user/workbench'];
    ok(first.artifacts?.some(name => name === 'extra.md') && first.artifacts?.filter(name => name === 'report.md').length === 1, `T1 工作台里的产物(got ${JSON.stringify(first.artifacts)})`);
    ok(first.changes?.length === 2 && first.diff?.length >= 1, `T2 工作台里的改动与对比(got ${JSON.stringify([first.changes, first.diff])})`);
    for (const key of Object.keys(looked).slice(1)) for (const part of ['artifacts', 'changes', 'diff'])
      ok(same(looked[key][part], first[part]), `T1/T2 ${key} 的${{ artifacts: '产物', changes: '改动', diff: '对比' }[part]}与「你开的/工作台」一字不差(got ${JSON.stringify(looked[key][part])})`);

    /* ── T3 在管家右栏里撤销一处 ── */
    for (const [who, thread] of Object.entries(threads)) {
      await places.column.open(thread); await places.column.page('changes'); await changeRows(places.column.changes);
      await ev(`[...document.querySelectorAll('#stewardChangesList .change-row')].find(r => r.querySelector('.change-name').textContent.trim() === 'extra.md').querySelector('.change-undo').click(), true`);
      ok(Boolean(await until(`document.querySelector('.modal-backdrop:not(.hidden) .confirm-foot .primary') ? 1 : null`)), `T3.0 ${who}:撤销先问一句`);
      await ev(`document.querySelector('.modal-backdrop:not(.hidden) .confirm-foot .primary').click(), true`);
      const gone = await until(`(() => { const n = document.querySelector('#stewardChangesList'); return n.querySelector('.change-row') && ![...n.querySelectorAll('.change-name')].some(x => x.textContent.trim() === 'extra.md') ? 1 : null; })()`);
      ok(Boolean(gone) && !fs.existsSync(path.join(thread.cwd, 'extra.md')) && fs.readFileSync(path.join(thread.cwd, 'report.md'), 'utf8').includes('第二版'), `T3 ${who}:只有那一个文件没了,名单当场少一行`);
      ok(await ev(`document.documentElement.getAttribute('data-shell-mode')`) === 'steward', `T3b ${who}:人还在管家视角里`);
      const left = await changeRows(places.column.changes);
      await places.workbench.open(thread); await places.workbench.page('changes');
      ok(same(await changeRows(places.workbench.changes), left), `T3c ${who}:工作台那边看到的也是撤销之后的样子(got ${JSON.stringify(left)})`);
    }
    if (process.env.TWO_VIEWS_OUT) { await places.column.open(threads.steward); for (const page of ['overview', 'artifacts', 'changes']) { await places.column.page(page); await sleep(400); fs.writeFileSync(path.join(process.env.TWO_VIEWS_OUT, page + '.png'), await fx.screenshot()); } }
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${JSON.stringify(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
