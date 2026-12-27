#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 管家右栏的「过程 / 产物 / 改动」三页只属于眼前这条线程(155 §3.2)。真浏览器。
//   P1 换线程:上一条的东西当场拿走。新的一条还没读到、或读不出来时,页上说一句,没有一个能按的撤销;按旧按钮什么都不发。
//   P2 线程往前走了一步:没变的行、打开的卡、选中的字、打开的对比都留着。
//   P3 「过程」停在最后一句;每一页记得自己看到哪儿。
//   P4 片子的预览:「交给它做」写进右栏这条线程的输入框,工作台那条的半句话一个字不动;换线程片子就停。
//   P5 「过程」里的片子能放,但没有写话的按钮;复制代码、复制明文照样能用 —— 即使工作台开着的是另一条。
//   P6 换语言,页上的字跟着换。
// 判定行:`THREAD PAGES BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { video } = require('./lib/reference-media-fixtures');
const runner = createRunner('THREAD PAGES BROWSER');
const { ok } = runner;

(async () => {
  let fx = null;
  const a = { title: '甲线程', step: '写甲' }, b = { title: '乙线程', step: '写乙' };
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-thread-pages-', width: 1500, height: 950, config: { permissionMode: 'auto', stewardThreadBriefV1: false, uiMode: 'pro' },
      beforeServe(f) {
        for (const [i, thread] of [a, b].entries()) { thread.cwd = path.join(f.root, 'folder-' + i); fs.mkdirSync(thread.cwd); }
        fs.writeFileSync(path.join(a.cwd, 'clip.mp4'), video);
        fs.writeFileSync(path.join(b.cwd, '乙的.md'), 'old first\nkept\nold last\n');
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, a.cwd, b.cwd].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async provider(c) {
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = JSON.stringify(asked?.content || '');
        const done = c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool'), name = /写甲/.test(last) ? '甲的.md' : /写乙/.test(last) ? '乙的.md' : '';
        if (name && !done) return c.toolCall('file_write', { path: name, content: '# ' + name + '\n' + (name === '乙的.md' ? 'kept\nnew last\n' : '') }, 'call_' + c.messages.length);
        c.text(name ? '写好了 `' + name + '`,片子在 `clip.mp4`。\n\n```js\nconst answer = 42;\n```\n\n' + Array.from({ length: 40 }, (_, i) => '第 ' + (i + 1) + ' 段说明。').join('\n\n') : '只是聊一句。');
        c.stop();
      },
      async prepare(f) {
        for (const thread of [a, b]) {
          thread.id = (await f.request('POST', '/api/sessions', { title: thread.title, cwd: thread.cwd })).json?.session?.id;
          await f.request('POST', '/api/chat/stream', { sessionId: thread.id, message: thread.step, cwd: thread.cwd }, 60000);
        }
        ok(fs.existsSync(path.join(a.cwd, '甲的.md')) && fs.existsSync(path.join(b.cwd, '乙的.md')), 'P0 两条线程各写了一个文件');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n), q = JSON.stringify;
    const row = thread => `document.querySelector('#railList [data-session-id="${thread.id}"] .steward-board-thread-title')`;
    const titled = thread => `document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}'`;
    const page = name => ev(`document.querySelector('#stewardDrawerPages [data-page="${name}"]').click(), true`);
    const open = async thread => { await until(`${row(thread)} ? 1 : null`); await ev(`${row(thread)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && ${titled(thread)} && document.getElementById('stewardDrawerPages').getBoundingClientRect().width > 0 ? 1 : null`); };
    const say = body => fx.request('POST', '/api/chat/stream', body, 60000);
    const bodyOf = '#stewardDrawerPage > :not([hidden])', shown = `(document.querySelector('${bodyOf}')?.textContent || '')`;
    // 记下发出去的每一条会动文件的请求;__hold / __fail 只管「读这条线程」那一发。
    await ev(`(() => { window.__sent = []; const real = window.fetch; window.fetch = async (url, options = {}) => { const u = String(url), get = (options.method || 'GET') === 'GET';
      if (!get && /rollback|rewind|restore/.test(u)) window.__sent.push(u + ' ' + options.body);
      if (get && window.__about && u.includes('/api/sessions/' + window.__about)) { if (window.__hold) await window.__hold; if (window.__fail) return new Response('{"ok":false,"error":{"code":"x","message":"x"}}', { status: 500, headers: { 'content-type': 'application/json' } }); }
      return real(url, options); }; window.open = () => null; return true; })()`);
    // 工作台那边开着乙,输入框里有半句话。
    await fx.setLens('classic'); await until(`${row(b)} ? 1 : null`); await ev(`${row(b)}.click(), true`); await until(`window.state.currentSession?.id === '${b.id}' ? 1 : null`);
    await ev(`(() => { const i = document.getElementById('promptInput'); i.value = '乙的半句话'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await fx.setLens('steward');

    /* ── P1 换线程 ── */
    ok(Boolean(await open(a)), 'P1.0 右栏开着甲');
    for (const name of ['process', 'artifacts', 'changes']) { await page(name); ok(Boolean(await until(`/甲的\\.md/.test(${shown}) ? 1 : null`)), `P1.0 甲的「${name}」画出来了`); }
    await ev(`(window.__old = [...document.querySelectorAll('#stewardChangesList .change-undo-all, #stewardChangesList .change-undo')], window.__about = '${b.id}', window.__hold = new Promise(go => { window.__go = go; }), true)`);
    ok(await ev('window.__old.length') === 2, 'P1.1 前提:甲的改动上有「撤销本轮」和「撤销」');
    await ev(`${row(b)}.click(), true`);
    await until(`document.getElementById('stewardDrawer').dataset.sessionId === '${b.id}' ? 1 : null`);
    for (const name of ['process', 'artifacts', 'changes']) {
      await page(name);
      const now = await ev(`({ text: ${shown}.trim(), buttons: document.querySelectorAll('${bodyOf} :is(.change-row, .artifact-row, .message) button').length })`);
      ok(!/甲的/.test(now.text) && /读取中/.test(now.text) && now.buttons === 0, `P1.2 乙还没读到:「${name}」里没有甲的东西,只说在读(got ${q(now)})`);
    }
    await ev(`(window.__old.forEach(b => b.click()), true)`); await sleep(300);
    ok(await ev('window.__sent.length') === 0 && !await ev(`!!document.querySelector('.modal-backdrop:not(.hidden) .confirm-foot')`) && fs.existsSync(path.join(a.cwd, '甲的.md')), 'P1.3 按到上一条线程留下的撤销:什么都不发,也不弹框');
    await ev(`(window.__fail = true, window.__go(), window.__hold = null, true)`);
    ok(Boolean(await until(`/没有读出来/.test(${shown}) ? 1 : null`)) && await ev(`document.querySelectorAll('${bodyOf} .change-row').length`) === 0, `P1.4 读不出来:页上说清楚,还是没有别人的改动(got ${q(await ev(shown))})`);
    await ev(`(window.__fail = false, true)`);
    ok(Boolean(await until(`/乙的\\.md/.test(${shown}) && !/甲的/.test(${shown}) ? 1 : null`, 400)), 'P1.5 读到之后自己补上乙的改动');
    await ev(`(window.__about = '', true)`);

    /* ── P2 往前走一步 ── */
    await page('process'); await until(`document.querySelectorAll('#stewardProcessList [data-message-key]').length === 2 ? 1 : null`);
    await ev(`(() => { const box = document.getElementById('stewardProcessList'); box.querySelectorAll('[data-message-key]').forEach(n => { n.__mine = true; }); const d = box.querySelector('details.tool-card, details'); d.open = true; window.__card = d;
      const p = [...box.querySelectorAll('.bubble p, .narrative-text p, p')].find(n => /第 3 段说明/.test(n.textContent)), r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()`);
    await say({ sessionId: b.id, message: '随便聊聊' });
    ok(Boolean(await until(`document.querySelectorAll('#stewardProcessList [data-message-key]').length === 4 && /只是聊一句/.test(${shown}) ? 1 : null`, 400)), 'P2.0 又跑了一轮,新的两条接在后面');
    const kept = await ev(`({ rows: [...document.querySelectorAll('#stewardProcessList [data-message-key]')].filter(n => n.__mine).length, open: window.__card.isConnected && window.__card.open, picked: getSelection().toString().trim() })`);
    ok(kept.rows === 2 && kept.open === true && kept.picked === '第 3 段说明。', `P2.1 原来的行没有重画,打开的卡和选中的字都在(got ${q(kept)})`);
    await page('changes'); await until(`document.querySelector('#stewardChangesList .change-view') ? 1 : null`);
    await ev(`document.querySelector('#stewardChangesList .change-view').click(), true`);
    const diff = `document.querySelectorAll('#stewardChangesPreview:not(.hidden) .cdiff-line').length`;
    ok(Boolean(await until(`${diff} > 0 ? 1 : null`)), 'P2.2 打开一处对比');
    ok(await ev(`[...document.querySelectorAll('#stewardChangesPreview .cdiff-line')].map(n => n.textContent.trim()).join('|').includes('−old first|+# 乙的.md|kept|−old last|+new last')`), 'P2.2a 两处修改之间没变的行只显示一次');
    await ev(`(document.querySelector('#stewardChangesList .change-card').__mine = true)`);

    await say({ sessionId: b.id, message: '再聊一句' });
    await page('process'); await until(`document.querySelectorAll('#stewardProcessList [data-message-key]').length === 6 ? 1 : null`, 400); await page('changes'); await sleep(600);
    ok(await ev(`${diff} > 0 && document.querySelector('#stewardChangesList .change-card').__mine === true`), 'P2.3 又一轮没动文件:名单没重画,对比还开着');

    /* ── P3 看到哪儿 ── */
    const scroller = `document.getElementById('stewardDrawerPages').parentElement`, gap = `Math.round(${scroller}.scrollHeight - ${scroller}.scrollTop - ${scroller}.clientHeight)`;
    await page('process'); await sleep(200);
    ok(await ev(gap) < 48 && await ev(`${scroller}.scrollHeight > ${scroller}.clientHeight + 200`), `P3.1 「过程」停在最后一句(差 ${await ev(gap)}px)`);
    await page('overview'); await page('process'); await sleep(200);
    ok(await ev(gap) < 48, `P3.2 去概览再回来,还在最后一句(差 ${await ev(gap)}px)`);
    await ev(`(${scroller}.scrollTop = 300, true)`); await page('changes'); await page('process'); await sleep(200);
    ok(Math.abs(await ev(`${scroller}.scrollTop`) - 300) < 3, `P3.3 往上翻过的,回来还在原处(got ${await ev(`${scroller}.scrollTop`)})`);

    /* ── P4 片子的预览 ── */
    await open(a); await page('artifacts');
    const clip = `[...document.querySelectorAll('#stewardArtifactsList .artifact-row')].find(r => r.querySelector('.artifact-name').textContent.trim() === 'clip.mp4')`;
    await until(`${clip} ? 1 : null`); await ev(`${clip}.querySelector('.mini').click(), true`);
    const player = `document.querySelector('#stewardArtifactPreview ruyi-reference video')`;
    ok(Boolean(await until(`${player} && ${player}.readyState >= 2 ? 1 : null`)), 'P4.0 右栏里放得出这段片子');
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`), named = (scope, key) => `[...document.querySelectorAll('${scope} button')].find(n => n.textContent.trim() === ${q(zh[key])})`;
    await ev(`${named('#stewardArtifactPreview', 'media.build')}.click(), true`);
    const boxes = await ev(`({ column: document.getElementById('stewardDrawerInput').value, workbench: document.getElementById('promptInput').value })`);
    ok(boxes.column.includes('clip.mp4') && boxes.workbench === '乙的半句话', `P4.1 话写进甲的输入框,工作台里乙的半句话没动(got ${q(boxes)})`);
    await ev(`(window.__clip = ${player}, window.__clip.muted = true, window.__clip.loop = true, window.__clip.play())`); await sleep(200);
    ok(await ev('window.__clip.paused') === false, 'P4.2 前提:片子在放');
    await open(b); await sleep(200);
    ok(await ev(`window.__clip.paused && !window.__clip.isConnected && document.getElementById('stewardArtifactPreview').childElementCount === 0`), 'P4.3 换线程:片子停了,预览是空的');

    /* ── P5 「过程」里能做的 ── */
    await fx.setLens('classic'); await until(`window.state.currentSession?.id === '${b.id}' ? 1 : null`); await fx.setLens('steward');
    await ev(`(() => { window.__copied = []; const c = navigator.clipboard; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async items => { for (const i of items) window.__copied.push(await (await i.getType('text/plain')).text()); }, writeText: async t => { window.__copied.push(t); }, readText: () => c.readText() } }); return true; })()`);
    await open(a); await page('process'); await until(`document.querySelector('#stewardProcessList .copy-code') ? 1 : null`);
    await ev(`document.querySelector('#stewardProcessList .privacy-code-copy-wrap .copy-code').click(), true`);
    const copied = await until(`window.__copied.length ? window.__copied : null`, 60);
    ok(copied && copied[0].trim() === 'const answer = 42;', `P5.1 复制代码:工作台开着另一条也复制得出(got ${q(copied || await ev(`[...document.querySelectorAll('#toastTray .toast')].map(n => n.textContent)`))})`);
    await ev(`(window.__copied = [], document.querySelector('#stewardProcessList .privacy-copy-options > button').click(), true)`);
    ok(Boolean(await until(`window.__copied.length ? 1 : null`, 60)), 'P5.2 「⋯」菜单里那一项也能用');
    ok(await ev(`[...document.querySelectorAll('#stewardProcessList .privacy-copy-options')].every(m => m.querySelector('button'))`), 'P5.3 没有打开之后空着的「⋯」');
    const reading = await ev(`(async () => { const { createThreadTranscript } = await import('/js/thread-transcript.js'), { mountReference } = await import('/js/reference-player.js');
      const box = document.createElement('div'); box.id = 'reading-test'; box.dataset.reading = ''; document.getElementById('stewardProcessList').append(box); mountReference(box, ${q(path.join(a.cwd, 'clip.mp4'))}, '${a.id}', { lazy: true });
      const start = box.querySelector('button'), { HARMLESS_BUTTONS } = await import('/js/thread-transcript.js'); const stays = start.matches(HARMLESS_BUTTONS.join()); start.click(); return stays; })()`);
    ok(reading === true && Boolean(await until(`document.querySelector('#reading-test video')?.readyState >= 2 ? 1 : null`)), 'P5.4 片子的「放一下」留在「过程」里,点了就放');
    ok(await ev(`!${named('#reading-test', 'media.build')} && !${named('#reading-test', 'media.still')} && document.querySelectorAll('#reading-test .reference-tools').length === 1`), 'P5.5 那里只能看,没有写话、取图的按钮');
    await ev(`(document.getElementById('reading-test').remove(), true)`);

    /* ── P6 换语言 ── */
    await page('changes'); await until(`document.querySelector('#stewardChangesList .change-undo-all') ? 1 : null`);
    const before = await ev(`document.querySelector('#stewardChangesList .change-undo-all').textContent`);
    await ev(`import('/js/i18n.js').then(m => m.setLocale('en-US')).then(() => true)`);
    ok(Boolean(await until(`(() => { const n = document.querySelector('#stewardChangesList .change-undo-all'); return n && n.textContent !== ${q(before)} && /^[\x20-\x7e]+$/.test(n.textContent.trim()) ? 1 : null; })()`, 300)), `P6 换成英文,「改动」页上的按钮也是英文(之前「${before}」)`);
    ok(fx.exceptions.length === 0, `P9 页面没有报错(got ${JSON.stringify(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
