'use strict';
// Ways to lose something without a word, tried with real keys and a real mouse.
//   A  Esc closes things. It ends a run only when it is pressed a second time after the line that says so, and never while something waits.
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, request, sleep } = require('./lib/browser-fixture');
const zh = require('../ruyi-workbench/app/public/locales/zh-CN.json');
const t = createRunner('QUIET LOSSES'), { ok } = t;

(async () => {
  let fx, slow = true;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-losses-', width: 1400, height: 900, config: { stewardEnabledV1: true, stewardThreadBriefV1: false, permissionMode: 'default' },
      provider: async ctx => {
        const said = String(ctx.messages.filter(m => m.role === 'user').at(-1)?.content || ''), answered = ctx.messages.at(-1)?.role === 'tool';
        if (said.includes('ASK') && ctx.body.tools?.length && !answered) return ctx.toolCall('file_write', { path: 'asked.txt', content: 'x' });
        if (said.includes('SLOW')) for (let i = 0; i < 400 && slow; i++) { ctx.text(i + '. '); await sleep(100); }
        ctx.text('Done.'); ctx.stop();
      } });
    const { cdp, evaluate: q, waitForEval: until } = fx;
    const click = async css => {
      const at = await q(`(() => { const n = document.querySelector(${JSON.stringify(css)}); n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    };
    const type = text => cdp.send('Input.insertText', { text });
    const says = key => until(`document.querySelector('#toastTray').textContent.includes(${JSON.stringify(zh[key])}) ? 1 : null`, 60);
    const quiet = () => q(`(document.querySelector('#toastTray').textContent = '', true)`);
    const send = async text => { await click('#promptInput'); await type(text); await fx.enter(); };
    const runs = () => q('Boolean(window.state.streaming)');

    // ── A ──
    await fx.setLens('classic');
    await send('SLOW'); await until('window.state.streaming && /3\\. /.test(document.querySelector("#messages").innerText) ? 1 : null');
    await fx.escape();
    ok(Boolean(await says('chat.escAgain')) && await runs(), 'A1 one Esc with nothing open: the run goes on, and a line says how to stop');
    await sleep(3300); await quiet(); await fx.escape(); await sleep(150); await fx.escape(); await sleep(300);
    ok(await runs() && Boolean(await says('chat.escAgain')), 'A2 a long time later, or faster than anybody reads, does not stop it');
    await sleep(3300); await fx.escape(); await says('chat.escAgain'); await sleep(700); await fx.escape();
    ok(Boolean(await until('window.state.streaming ? null : 1', 200)), 'A3 the second press after the line stops it'); slow = false;
    await sleep(1500);   // the stop is finished on the server as well
    await send('ASK');
    ok(Boolean(await until(`document.querySelector('.permission-modal') ? 1 : null`, 400)), `A4 a permission is asked for (${JSON.stringify(await q(`[document.querySelector('#toastTray').innerText, document.querySelector('#promptInput').value, document.querySelector('#messages').innerText.slice(-80)]`))})`); await sleep(700); await quiet();
    for (let i = 0; i < 4; i++) { await fx.escape(); await sleep(1200); }
    const pending = (await request(fx.appPort, 'GET', '/api/interventions?limit=100', null, fx.token)).json.pending.length;
    ok(await runs() && pending === 1 && Boolean(await says('chat.escWaiting')), `A5 four times Esc: its window is away, the run and the question are still there (${JSON.stringify([await runs(), pending])})`);
    await q(`(document.querySelector('.prompt-dock-pill, .prompt-dock button')?.click(), true)`); await until(`document.querySelector('.prompt-dock-panel .pd-allow') ? 1 : null`); await sleep(700);
    await q(`(document.querySelector('.prompt-dock-panel .pd-allow')?.click(), true)`); await until('window.state.streaming ? null : 1', 300);

    ok(!fx.exceptions.length, 'C1 nothing broke meanwhile — ' + fx.exceptions.join(' | '));
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
