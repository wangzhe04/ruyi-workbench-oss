#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// The stop key in the page (js/desktop-hands.js, js/settings-catalog.js): the setting, the line that stands above both views after a stop,
// the button that lets Ruyi go on, and the sentence in the thread. The component is the fake of desktop-stop-key.e2e.js.
const fs = require('fs'), os = require('os'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('DESKTOP STOP KEY BROWSER');
const { ok } = t;
(async () => {
  const ACC = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-hands-page-')), stopFile = path.join(ACC, 'hands-stopped.json');
  const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const until = async (test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const got = await test(); if (got) return got; } return null; };
  let fx = null, told = '';
  try {
    // A turn waits 1.5 s for a component and then begins without its tools. Here it waits until the component is there, also on a busy computer.
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-stop-key-', width: 1280, height: 800, serverEnv: { WCW_BRIDGED_TURN_WAIT_MS: '60000', WCW_DATA_DIR: ACC },
      config: { theme: 'light', locale: 'zh-CN', permissionMode: 'bypass', toolLoadingMode: 'full',
        desktopMcp: { enabled: true, command: process.execPath, args: [path.join(__dirname, 'lib/fake-desktop-component.js')], cwd: '', autodetect: false } },
      provider: ctx => { const result = (ctx.body.messages || []).filter(one => one.role === 'tool').at(-1); if (result) told = JSON.stringify(result).slice(0, 900); if (ctx.body.stream !== false && !ctx.answered) ctx.toolCall('ai_computer_control__mouse_drag', { duration: 30 }); else { ctx.text('finished'); ctx.stop(); } } });
    const ev = expr => fx.evaluate(expr), bar = `(() => { const b = document.getElementById('desktopHandsBar'); return b && !b.classList.contains('hidden') && b.offsetHeight > 0 ? b.textContent : null; })()`;

    // S: the setting
    await ev(`document.getElementById('openSettingsBtn').click()`);
    await ev(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); document.querySelector('#settingsTabs button[data-stab="security"]').click(); })()`);
    const select = await fx.waitForEval(`(() => { const n = document.getElementById('setcat_desktopStopKey'); return n && n.offsetHeight ? { value: n.value, words: [...n.options].map(o => o.textContent) } : null; })()`, 100);
    ok(select?.value === 'ctrl-alt-esc' && select.words.join('|') === 'Ctrl + Alt + Esc|Ctrl + Alt + Backspace|Pause|不用停止键', `S1 the key can be chosen under permissions and safety (${JSON.stringify(select)})`);
    await ev(`(() => { const n = document.getElementById('setcat_desktopStopKey'); n.value = 'pause'; n.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok(await until(() => readJson(path.join(ACC, 'hands.json'))?.stop_key === 'pause'), 'S2 a choice is saved at once and reaches the component');
    await ev(`(() => { const n = document.getElementById('setcat_desktopStopKey'); n.value = 'off'; n.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok(await until(() => readJson(path.join(ACC, 'hands.json'))?.stop_key === 'off'), 'S3 it can be switched off');
    const hand = `document.getElementById('setcat_desktopPauseOnPerson')`;
    ok(await ev(`${hand}.checked`) === false, 'S4 "let go when I move" is off as shipped');
    await ev(`(${hand}.checked = true, ${hand}.dispatchEvent(new Event('change', { bubbles: true })))`);
    ok(await until(() => readJson(path.join(ACC, 'hands.json'))?.pause_on_person === true), 'S5 and can be switched on');
    await fx.escape();
    ok(await ev(bar) === null, 'L0 no line while nothing was stopped');

    // T: the thread
    await fx.setLens('classic');
    await ev(`(() => { const box = document.getElementById('promptInput'); box.value = 'drag it'; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); })()`);
    ok(await until(() => { try { return /mouse_drag/.test(fs.readFileSync(path.join(ACC, 'calls.ndjson'), 'utf8')); } catch { return false; } }, 20000), 'T0 the component drags');
    if (!fs.existsSync(path.join(ACC, 'calls.ndjson'))) console.log('     the page then: ' + told);
    fs.writeFileSync(path.join(ACC, 'press'), '');
    ok(await fx.waitForEval(`document.querySelector('#messages')?.textContent.includes('你按了停止键，这一轮停在了这里。') ? 1 : null`, 200), 'T1 the thread says in plain words what stopped it');
    const said = await fx.waitForEval(bar, 100);
    ok(/如意已经放开鼠标和键盘/.test(said || '') && /让它继续/.test(said || ''), `L1 the line stands above the views (${said})`);
    await fx.setLens('steward');
    ok(Boolean(await ev(bar)), 'L2 in both views');
    if (process.env.RUYI_SHOT) { await fx.setLens('classic'); await sleep(400); fs.writeFileSync(process.env.RUYI_SHOT, await fx.screenshot()); }
    await fx.reload();
    ok(Boolean(await fx.waitForEval(bar, 200)), 'L3 and after the page is loaded again');
    ok(await ev(`(() => { const b = document.getElementById('desktopHandsResume'); return b.tagName === 'BUTTON' && b.offsetHeight >= 20 && document.documentElement.scrollWidth <= innerWidth; })()`), 'L4 with a button that can be reached, and no sideways scrolling');
    await ev(`document.getElementById('desktopHandsResume').click()`);
    ok(await until(async () => !fs.existsSync(stopFile) && await ev(bar) === null), 'L5 one click lets Ruyi go on, and the line is gone');
    fs.writeFileSync(stopFile, JSON.stringify({ why: 'person', key: 'Ctrl+Alt+Esc', at: Date.now() / 1000, kept: true }));
    await fx.reload();
    ok(/^你动了鼠标或键盘，如意先停手了。/.test(await fx.waitForEval(bar, 200) || ''), 'L6 when the person took the mouse the line says that');
    ok(!(fx.exceptions || []).length, `X no uncaught error (${JSON.stringify(fx.exceptions || []).slice(0, 300)})`);
  } catch (error) { ok(false, 'the test ran to its end: ' + (error?.stack || error)); }
  finally { try { if (fx) await fx.close(); } catch { /* gone */ } fs.rmSync(ACC, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  t.done({ exit: true });
})();
