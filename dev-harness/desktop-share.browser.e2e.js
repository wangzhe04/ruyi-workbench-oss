#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// "Hand it to Ruyi" in the page (js/desktop-hands.js, 13by): the two settings, the line that asks for what the component refused, what a click
// writes down for the component, and the way back. The component is the fake of desktop-stop-key.e2e.js; the rules themselves are tested with the real
// one in mcp/ai-computer-control/tests/smoke_hand_over.py, smoke_whose_window.py and smoke_lent_screen.py.
const fs = require('fs'), os = require('os'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('DESKTOP SHARE BROWSER');
const { ok } = t;
(async () => {
  const ACC = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-share-page-')), at = name => path.join(ACC, name);
  const read = name => { try { return JSON.parse(fs.readFileSync(at(name), 'utf8')); } catch { return null; } };
  const until = async (test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const got = await test(); if (got) return got; } return null; };
  const TITLE = 'Budget <img src=x onerror="window.__evil=1">.xlsx - Excel', WINDOW = { handle: 4711, pid: 40, born: 1010.25, title: TITLE, process: 'EXCEL.EXE' };
  const calls = () => { try { return fs.readFileSync(at('calls.ndjson'), 'utf8').split('\n').filter(line => /type_text/.test(line)).length; } catch { return 0; } };
  let fx = null;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-share-', width: 1280, height: 800, waitForTool: 'ai_computer_control__type_text', serverEnv: { WCW_DATA_DIR: ACC, FAKE_SHARING: '1' },
      config: { newLook: false, theme: 'light', locale: 'zh-CN', permissionMode: 'bypass', toolLoadingMode: 'full',
        desktopMcp: { enabled: true, command: process.execPath, args: [path.join(__dirname, 'lib/fake-desktop-component.js')], cwd: '', autodetect: false } },
      provider: ctx => { if (ctx.body.stream !== false && ctx.messages.at(-1)?.role !== 'tool') ctx.toolCall('ai_computer_control__type_text', {}); else { ctx.text('finished'); ctx.stop(); } } });
    const ev = expr => fx.evaluate(expr), bar = `(() => { const b = document.getElementById('desktopShareBar'); return b && !b.classList.contains('hidden') && b.offsetHeight > 0 ? b.textContent : null; })()`;
    const press = words => ev(`(() => { const b = [...document.querySelectorAll('#desktopShareBar button')].find(one => one.textContent === ${JSON.stringify(words)}); b?.click(); return Boolean(b); })()`);
    // While a thread is still being opened the page keeps the words in the box, so that they do not go to another one: then once more.
    const say = async words => { for (let n = 0; n < 10; n++) {
      await ev(`(() => { const box = document.getElementById('promptInput'); box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); })()`);
      if (await until(() => ev(`document.getElementById('promptInput').value === ''`), 2000)) return;
    } };

    await ev(`document.getElementById('openSettingsBtn').click()`);
    await ev(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); document.querySelector('#settingsTabs button[data-stab="security"]').click(); })()`);
    const box = key => `document.getElementById('setcat_${key}')`, set = (key, on) => ev(`(${box(key)}.checked = ${on}, ${box(key)}.dispatchEvent(new Event('change', { bubbles: true })))`);
    ok(await fx.waitForEval(`${box('desktopSharing')}?.offsetHeight !== undefined && ${box('desktopPresenting')} ? 1 : null`, 100), 'S0 both settings stand under permissions and safety');
    ok(await ev(`!${box('desktopSharing')}.checked && !${box('desktopPresenting')}.checked`), 'S1 and are off as shipped');
    await set('desktopSharing', true);
    ok(await until(() => read('hands.json')?.sharing === true), 'S2 switched on, it reaches the component');
    await set('desktopPresenting', true);
    ok(await until(() => read('hands.json')?.presenting === true), 'S3 so does "I am presenting"');
    await fx.escape();
    ok(/^你在演示/.test(await fx.waitForEval(bar, 100) || ''), 'P1 the page says that it is on');
    ok(await press('演示完了') && await until(async () => read('hands.json')?.presenting === false && await ev(bar) === null), 'P2 one click ends it');

    await fx.setLens('classic');
    fs.writeFileSync(at('answer.json'), JSON.stringify({ ok: false, held_back: 'window', window: WINDOW, error: 'This window belongs to the person.' }));
    await say('write it in');
    ok(await until(() => calls() === 1, 20000), 'W0 the component is asked');
    const line = await fx.waitForEval(bar, 200);
    ok(line?.includes('如意想用「' + TITLE.slice(0, 20)) && /交给如意/.test(line), `W1 the line asks for the window (${line})`);
    ok(await ev(`!window.__evil && !document.querySelector('#desktopShareBar img')`), 'W2 its title is text and nothing else');
    ok(!(read('hands-given.json')?.windows?.length), 'W3 nothing is handed over yet');
    ok(await ev(`[...document.querySelectorAll('#desktopShareBar button')].every(b => b.offsetHeight >= 20) && document.documentElement.scrollWidth <= innerWidth`), 'W4 the buttons can be reached, and nothing scrolls sideways');
    if (process.env.RUYI_SHOT) fs.writeFileSync(process.env.RUYI_SHOT, await fx.screenshot());
    ok(await press('交给如意') && await until(() => read('hands-given.json')?.windows?.[0]?.handle === 4711), 'W5 a click hands over this one');
    ok(/^交给如意的窗口/.test(await until(async () => { const now = await ev(bar); return /^交给如意的窗口/.test(now || '') && now; }) || ''), 'W6 the line says what Ruyi has');
    await fx.reload();
    ok(/^交给如意的窗口/.test(await fx.waitForEval(bar, 200) || ''), 'W7 also after the page is loaded again');
    ok(await press('拿回来') && await until(async () => read('hands-given.json')?.windows?.length === 0 && await ev(bar) === null), 'W8 and one click takes it back');

    fs.writeFileSync(at('answer.json'), JSON.stringify({ ok: false, held_back: 'desktop', error: 'x' }));
    await until(() => ev(`!document.getElementById('sendBtn').disabled`)); await say('and now with the mouse');
    await until(() => calls() === 2, 20000); const wants = await until(async () => { const now = await ev(bar); return /^如意想用你的鼠标和键盘/.test(now || '') && now; });
    ok(wants, `D1 mouse and keyboard are asked for in the same way (${calls()} calls, ${wants || await ev(bar)}, ${await ev(`document.getElementById('sendBtn').disabled + ' ' + document.getElementById('promptInput').value`)})`);
    ok(await press('不用') && await until(async () => await ev(bar) === null) && !read('hands-given.json')?.desktop, 'D2 "no" hands nothing over');
    ok(!(fx.exceptions || []).length, `X no uncaught error (${JSON.stringify(fx.exceptions || []).slice(0, 300)})`);
  } catch (error) { ok(false, 'the test ran to its end: ' + (error?.stack || error)); }
  finally { try { if (fx) await fx.close(); } catch { /* gone */ } fs.rmSync(ACC, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  t.done({ exit: true });
})();
