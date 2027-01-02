#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 155 §3.2「一条线程，一套逻辑」的成对测试。真浏览器。
//   同一件事由两条线程各做一遍:「你开的」与「管家开的」。每条线程再在两个视角里各看一遍:工作台右栏,与管家右栏的同名那一页。
//   T0c 正文:「过程」页与工作台的对话一字不差;读的那一份里没有会动线程的按钮(T4)。
//   T1 产物:同一份名单、同样的分组。  T2 改动:同样的回合、同样的文件与操作;「查看改动」画出同样的对比。
//   T3 在管家右栏里撤销一处:文件真的没了,工作台那边也看得见;人还在管家视角里。
//   T5 委托书折叠起来的那一半(管家补充)两个视角一样;你开的那条没有。  T6 会话头上不同的只有 DIFFERENCES.head 里那几格。
//   T7 作品:同样的几行、同样的说法。
//   允许不同的只有 DIFFERENCES 这几条(155 §3.3 有意保留的,外加「谁开的」本身)。发话那一半在 thread-say(.browser).e2e。
// 判定行:`THREAD TWO VIEWS BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { loadServerInternals } = require('./lib/server-internals');
const runner = createRunner('THREAD TWO VIEWS BROWSER');
const { ok } = runner;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 「线程是谁开的,只影响谁替你做决定,不影响怎么跑、怎么显示、记在哪。」允许的不同全在这里;多一条就是分叉,先改计划再改表。
const DIFFERENCES = {
  // 起手给哪些工具,看第一条消息里的字(unit/thread-one-entry.test.js)。这里的补充故意不提文件,两条线程的工具表也就逐字相同(T6)。
  message: '第一条消息是委托书:你的原话,加一段折叠起来的管家补充(T5)',
  engine: '管家开的线程不走 Claude Code / Kimi Code —— unit/steward-config-tier.test.js',
  presence: '没人在场时不放宽权限 —— unit/steward-exempt.test.js',
  steps: '分步任务按顺序执行,失败处停下 —— steward-multistep.e2e.js',
  // 会话头上允许不同的格子,和它为什么不同。
  head: { id: '编号', missionId: '建的时候等于自己的编号', title: '名字', cwd: '文件夹', createdAt: '时间', updatedAt: '时间', savedAt: '时间', writeSeq: '第几次落盘', bodyCommit: '这次落盘的随机编号', messages: '另外比', stewardLastTurn: '时间',
    origin: '谁开的', createdBy: '谁开的', launchedBy: '收件箱管不管它', kind: '任务还是随口一问', titleSource: '名字是谁起的', brief: '委托书', engineRoute: 'engine:开的那一刻就定下端点' },
};

(async () => {
  let fx = null;
  const threads = { user: { title: '你开的' }, steward: { title: '管家开的' } };
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-two-views-', width: 1500, height: 950, config: { newLook: false, permissionMode: 'auto', stewardThreadBriefV1: false, uiMode: 'pro' },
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
        // 起手的工具表还看这台电脑上有什么。头一次探测没做完就开跑的那条线程会少几样(GitHub 上出现过),所以等它做完再开第一条。
        await f.request('GET', '/api/capabilities', undefined, 60000);
        threads.user.id = (await f.request('POST', '/api/sessions', { title: threads.user.title, cwd: threads.user.cwd })).json?.session?.id;
        for (const message of ['第一步：写报告', '第二步：改一版并补充']) await f.request('POST', '/api/chat/stream', { sessionId: threads.user.id, message, cwd: threads.user.cwd }, 60000);
        const made = await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: threads.steward.title, cwd: threads.steward.cwd, brief: { userText: '第一步：写报告', goal: '写一份报告', acceptance: ['三句话以内'], constraints: ['语气平实'] } } } }, 60000);
        threads.steward.id = made.json?.result?.sessionId || made.json?.sessionId;
        const settled = async (id, turn) => { for (let i = 0; i < 300; i++) { const s = (await f.request('GET', `/api/sessions/${id}?view=transcript`)).json; if (s?.session?.turnSeq >= turn && s.resumable?.live !== true && s.session.messages.some(m => m.role === 'assistant' && m.turnSeq === turn && m.turnSummary)) return s.session; await sleep(100); } return null; };
        ok(Boolean(threads.steward.id && await settled(threads.steward.id, 1)), `T0 管家开了一条线程并跑完第一步(got ${JSON.stringify(made.json).slice(0, 200)})`);
        await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: threads.steward.id, message: '第二步：改一版并补充' } } }, 60000);
        for (const thread of Object.values(threads)) thread.session = await settled(thread.id, 2);
        ok(Object.values(threads).every(thread => thread.session && fs.existsSync(path.join(thread.cwd, 'extra.md'))), 'T0b 两条线程都做完了同样的两步');
        // 两条线程各记上同样的两件作品(组件本身不在这一件里:hyperlink-works.browser 与 hyperlink-late-jobs)。
        process.env.RUYI_HOME = f.home; process.env.WIN_CLAUDE_WORKBENCH_HOME = f.home;
        const s = loadServerInternals(['loadSession', 'saveSession']);
        for (const thread of Object.values(threads)) {
          const session = await s.loadSession(thread.id);
          session.messages.findLast(m => m.turnSummary).turnSummary.works = [{ run: 'a1'.repeat(16), component: 'motion', title: 'kimodo_generate', state: 'done', files: 2, verdict: 'pass', main: { ref: 'rlink:' + 'a1'.repeat(16) + ':0', type: 'motion.clip' } }, { run: 'b2'.repeat(16), component: 'my-own-tool', title: 'make_it', state: 'failed' }];
          await s.saveSession(session);
        }
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n);
    const row = id => `document.querySelector('#railList [data-session-id="${id}"] .steward-board-thread-title')`;
    const places = {
      workbench: {
        async open(thread) { await fx.setLens('classic'); await until(`${row(thread.id)} ? 1 : null`); await ev(`${row(thread.id)}.click(), true`); return until(`window.state.currentSession?.id === '${thread.id}' ? 1 : null`); },
        async page(name) { await ev(`document.querySelector('.tool-tabs [data-tab="${name}"]').click(), true`); },
        messages: '#messages', artifacts: '#artifactsList', changes: '#changesList', preview: '#changesPreview',
      },
      column: {
        async open(thread) { await fx.setLens('steward'); await until(`${row(thread.id)} ? 1 : null`); await ev(`${row(thread.id)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}' ? 1 : null`); },
        async page(name) { await ev(`document.querySelector('#stewardDrawerPages [data-page="${name}"]').click(), true`); },
        messages: '#stewardProcessList', artifacts: '#stewardArtifactsList', changes: '#stewardChangesList', preview: '#stewardChangesPreview',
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
      if (where === 'column') await place.page('process');
      // 每条消息:谁说的、正文、工具卡(名字、状态、参数与结果)。时间、头像、动作按钮不算正文。
      at.text = await until(`(() => { const rows = [...document.querySelectorAll('${place.messages} .message[data-message-key]')]; if (rows.length < 4) return null;
        const said = n => [...n.querySelectorAll('.bubble, .narrative-text, .tc-name, .tc-status, .tc-detail pre, .thinking-body')].map(x => { const c = x.cloneNode(true); c.querySelectorAll('button').forEach(b => b.remove()); return c.textContent.trim(); });
        return rows.map(n => [n.classList.contains('user') ? 'user' : 'assistant', ...said(n)]); })()`);
      at.fold = await ev(`[...document.querySelectorAll('${place.messages} details.brief-fence')].map(n => n.textContent)`);
      if (where === 'column') await place.page('overview');
      at.works = await until(`(() => { const rows = [...document.querySelectorAll('${where === 'column' ? '#stewardDrawerWorks' : '#messages'} .turn-work')]; return rows.length ? rows.map(n => [n.dataset.run, n.querySelector('.turn-work-name').textContent, n.querySelector('.turn-work-state').textContent]) : null; })()`);
      await place.page('artifacts'); at.artifacts = await artifactRows(place.artifacts);
      await place.page('changes'); at.changes = await changeRows(place.changes);
      await ev(`document.querySelector('${place.changes} .change-view').click(), true`);
      at.diff = await until(`(() => { const box = document.querySelector('${place.preview}'); const lines = box && [...box.querySelectorAll('.cdiff-line')]; return lines && lines.length ? lines.map(l => l.textContent) : null; })()`);
    }
    const first = looked['user/workbench'], plain = value => JSON.stringify(value).replaceAll('folder-steward', 'folder-user');
    ok(first.text?.length === 4 && JSON.stringify(first.text).includes('第二版') && JSON.stringify(first.text).includes('写好了'), `T0c 工作台里的正文(got ${JSON.stringify(first.text).slice(0, 300)})`);
    ok(same(looked['user/column'].text, first.text), `T0c user/column 的正文与「你开的/工作台」一字不差(got ${JSON.stringify(looked['user/column'].text).slice(0, 300)})`);
    // 管家开的那条:第一条是委托书,正文印的是用户原话(T5 看折叠起来的那一半);文件夹名字不同。
    const fold = looked['steward/workbench'].fold;
    ok(same(first.fold, []) && same(looked['user/column'].fold, []) && fold.length === 1 && fold[0].trim().length > 0 && same(looked['steward/column'].fold, fold), `T5 管家补充折在第一条消息里,两个视角一字不差;你开的那条没有(got ${JSON.stringify([fold, looked['steward/column'].fold]).slice(0, 300)})`);
    const [mine, theirs] = [threads.user.session, threads.steward.session].map(s => ({ ...s, recentUserRequest: { ...s.recentUserRequest, at: '' } })), differs = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].filter(key => !same(mine[key], theirs[key]));
    ok(differs.every(key => Object.hasOwn(DIFFERENCES.head, key)), `T6 会话头上不同的都在表里(表外:${differs.filter(key => !Object.hasOwn(DIFFERENCES.head, key)).map(key => key + '=' + JSON.stringify([mine[key], theirs[key]]).slice(0, 160)).join(' | ')})`);
    ok(first.works?.length === 2 && Object.values(looked).every(at => same(at.works, first.works)), `T7 作品:四处看到的是同样两行(got ${JSON.stringify(Object.fromEntries(Object.entries(looked).map(([key, at]) => [key, at.works]))).slice(0, 500)})`);
    ok(same(looked['steward/column'].text, looked['steward/workbench'].text), 'T0c steward:两个视角里的正文一字不差');
    ok(plain(looked['steward/workbench'].text.slice(1)) === plain(first.text.slice(1)), `T0c steward 的正文与「你开的」相同(got ${plain(looked['steward/workbench'].text.slice(1)).slice(0, 400)})`);
    ok(first.artifacts?.some(name => name === 'extra.md') && first.artifacts?.filter(name => name === 'report.md').length === 1, `T1 工作台里的产物(got ${JSON.stringify(first.artifacts)})`);
    ok(first.changes?.length === 2 && first.diff?.length >= 1, `T2 工作台里的改动与对比(got ${JSON.stringify([first.changes, first.diff])})`);
    for (const key of Object.keys(looked).slice(1)) for (const part of ['artifacts', 'changes', 'diff'])
      ok(same(looked[key][part], first[part]), `T1/T2 ${key} 的${{ artifacts: '产物', changes: '改动', diff: '对比' }[part]}与「你开的/工作台」一字不差(got ${JSON.stringify(looked[key][part])})`);

    /* ── T4 读的那一份:只剩没有后果的按钮 ── */
    {
      const harmless = (await ev(`import('/js/thread-transcript.js').then(m => [...m.HARMLESS_BUTTONS])`)).join();
      // 一条攒齐了会动线程的东西的线程:失败、被停下、还挂着的权限、能重试、能回溯、能撤销。读会话的回包换成它,两个视角各画一遍。
      const at = new Date().toISOString(), messages = [
        { role: 'user', content: '第一句', turnSeq: 1, createdAt: at }, { role: 'assistant', content: '', turnSeq: 1, createdAt: at, segments: [{ id: 'e', type: 'error', text: 'HTTP 500', errorClass: 'server_error' }] },
        { role: 'user', content: '第二句', turnSeq: 2, createdAt: at }, { role: 'assistant', content: '写到一半', source: 'aborted', turnSeq: 2, createdAt: at },
        { role: 'user', content: '第三句', turnSeq: 3, createdAt: at }, { role: 'assistant', content: '等你', turnSeq: 3, createdAt: at, toolCalls: [],
          segments: [{ id: 'p', type: 'permission', status: 'pending', requestId: 'perm_x', toolName: 'powershell_run' }, { id: 't', type: 'text', text: '等你' }],
          turnSummary: { turnSeq: 3, commands: 0, artifacts: [], filesChanged: [{ path: 'C:\\x\\a.md', op: 'modify', revertible: true, entrySeq: 1 }] } }];
      await ev(`(() => { window.__said = ${JSON.stringify(messages)}; const real = window.fetch; window.fetch = async (url, options = {}) => {
        if (!window.__said || !String(url).includes('/api/sessions/${threads.user.id}') || (options.method || 'GET') !== 'GET') return real(url, options);
        const headers = new Headers(options.headers); headers.delete('if-none-match');
        const reply = await real(url, { ...options, headers }), data = await reply.json();
        if (data.session) data.session.messages = window.__said;
        return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } }); }; return true; })()`);
      const acting = host => `(() => { const box = document.querySelector('${host}'); if (!box || !/等你/.test(box.textContent)) return null;
        return { text: box.textContent, bad: [...box.querySelectorAll('button')].filter(b => !b.matches(${JSON.stringify(harmless)})).map(b => (b.dataset.act || b.className || '') + '|' + b.textContent.trim()) }; })()`;
      await places.workbench.open(threads.steward); await places.workbench.open(threads.user);
      const there = await until(acting('#messages'));
      ok(there && ['retry', 'resume'].every(act => there.bad.some(b => b.startsWith(act + '|'))) && there.bad.some(b => /允许|看详情/.test(b)) && there.bad.some(b => /撤销/.test(b)), `T4.0 对照:工作台里这些按钮都在(got ${JSON.stringify(there?.bad)})`);
      await places.column.open(threads.steward); await places.column.open(threads.user); await places.column.page('process');
      const here = await until(acting('#stewardProcessList'));
      ok(here && here.bad.length === 0, `T4 右栏的「过程」里一个会动线程的按钮都没有(got ${JSON.stringify(here?.bad)})`);
      ok(here && ['第一句', '第二句', '写到一半', '第三句', '等你'].every(line => here.text.includes(line)), 'T4b 话一句不少');
      // 队列晚一步才知道那个申请时,工作台那张卡会就地补一次按钮;读的那一份不补。
      await ev(`(document.dispatchEvent(new CustomEvent('ruyi:prompt-offered', { detail: { id: 'perm_x' } })), true)`);
      const later = await ev(acting('#stewardProcessList'));
      ok(later && later.bad.length === 0, `T4c 申请晚到也不长出按钮(got ${JSON.stringify(later?.bad)})`);
      await ev('(window.__said = null, true)');
      await places.workbench.open(threads.steward); await places.workbench.open(threads.user);
    }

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
    if (process.env.TWO_VIEWS_OUT) { await places.column.open(threads.steward); for (const page of ['overview', 'process', 'artifacts', 'changes']) { await places.column.page(page); await sleep(400); fs.writeFileSync(path.join(process.env.TWO_VIEWS_OUT, page + '.png'), await fx.screenshot()); } }
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${JSON.stringify(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
