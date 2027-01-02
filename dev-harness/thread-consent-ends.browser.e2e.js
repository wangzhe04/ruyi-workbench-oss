#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）
// 真实浏览器 E2E：「这条线程里，这个操作不再问我」有头有尾（3.3 走查 switches 第 4 条）。
//   C1 勾上之后同一操作不再问，对话框上方写着哪几样不再问；C2 别处（另一扇窗口、管家）把线程改严：那一句当场收起，下一次照问；
//   C3 再勾一次，按那枚按钮收回：下一次照问。窄屏上那一句不撑破页面。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const t = createRunner('THREAD CONSENT ENDS BROWSER'), { ok } = t;
(async () => {
  let fx = null, work = '', n = 0;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-consent-', config: { newLook: false, permissionMode: 'default', uiMode: 'simple' },
      provider: async ctx => { const said = ctx.messages.filter(m => m.role === 'user' && /记一笔/.test(JSON.stringify(m.content))).length; if ((ctx.body.tools || []).length && n < said) { ctx.toolCall('file_write', { path: path.join(work, `n${++n}.md`), content: '字' }, 'call_' + n); return; } ctx.text('写好了。'); ctx.stop(); },
      prepare: async f => { work = f.work; } });
    const ev = expression => fx.evaluate(expression), written = async i => { for (let k = 0; k < 150; k++) { if (fs.existsSync(path.join(fx.work, `n${i}.md`))) return true; await sleep(100); } return false; };
    const line = () => ev(`(() => { const p = document.getElementById('threadConsent'); return p.offsetParent ? p.innerText : ''; })()`);
    const modal = `document.querySelector('.modal-backdrop.permission-modal')`;
    const say = async () => { await fx.waitForEval(`document.getElementById('sendBtn').offsetParent && !window.state.activeTurns?.size ? 1 : null`, 300); await ev(`(() => { const i = document.getElementById('promptInput'); i.focus(); i.value = '记一笔'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`); };
    const allow = async tick => { await fx.waitForEval(`${modal} ? 1 : null`, 300); await sleep(800); await ev(`(() => { const m = ${modal}; if (${tick}) { const box = [...m.querySelectorAll('label')].find(l => /这条线程里/.test(l.textContent)).querySelector('input'); box.click(); } m.querySelector('button.primary').click(); return true; })()`); };
    await ev(`(document.querySelector('#lensSeg [data-lens="classic"]') || { click() {} }).click(), true`);
    await fx.waitForEval(`document.documentElement.getAttribute('data-shell-mode') === 'classic' ? 1 : null`);
    await ev(`document.getElementById('newSessionBtn').click(), true`); await sleep(800);
    ok(await line() === '', 'C0 没有同意过：没有这一句');
    await say(); await allow(true); ok(await written(1), 'C1 前提：勾上并允许，文件写出来');
    await say(); ok(await written(2) && !await ev(`Boolean(${modal})`), 'C1 同一操作不再问');
    const said = await line(); ok(/不再问你/.test(said) && /恢复询问/.test(said) && !/file_write/.test(said), 'C1b 对话框上方写着不再问什么，说的是人话：' + said);
    await fx.resize(390, 800); ok(await ev(`document.documentElement.scrollWidth <= innerWidth + 1`), 'C1c 窄屏不撑破'); await fx.resize(1280, 860);
    const id = await ev(`String(window.state.currentSession?.id || '')`);
    const widen = await fx.request('PATCH', '/api/sessions/' + id, { permissionMode: 'acceptEdits' }), tighten = await fx.request('PATCH', '/api/sessions/' + id, { permissionMode: 'default' });
    ok(widen.status === 200 && tighten.status === 200 && Boolean(await fx.waitForEval(`!document.getElementById('threadConsent').innerText ? 1 : null`, 100)), 'C2 别处把线程改严：那一句当场收起 ' + await line());
    await say(); ok(Boolean(await fx.waitForEval(`${modal} ? 1 : null`, 300)) && !fs.existsSync(path.join(fx.work, 'n3.md')), 'C2b 下一次照问');
    await allow(true); ok(await written(3) && /不再问你/.test(await line()), 'C3 前提：再勾一次');
    await ev(`document.querySelector('#threadConsent button').click(), true`); ok(await line() === '', 'C3 按「恢复询问」：那一句收起');
    await say(); ok(Boolean(await fx.waitForEval(`${modal} ? 1 : null`, 300)), 'C3b 又问了');
    ok(fx.exceptions.length === 0, 'F1 零未捕获异常 ' + JSON.stringify(fx.exceptions));
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: false }); }
  t.done({ exit: true });
})();
