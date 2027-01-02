'use strict';
const fs = require('fs'), path = require('path');
// Two ways to lose something without a word, tried with real keys and a real mouse.
//   A  Esc closes things. It ends a run only when it is pressed a second time after the line that says so, and never while something waits.
//   B  what was typed into the settings is saved, or somebody is asked, before the window closes.
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, request, sleep } = require('./lib/browser-fixture');
const zh = require('../ruyi-workbench/app/public/locales/zh-CN.json');
const t = createRunner('QUIET LOSSES'), { ok } = t;

(async () => {
  let fx, slow = true;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-losses-', width: 1400, height: 900, config: { newLook: false, stewardEnabledV1: true, stewardThreadBriefV1: false, permissionMode: 'default' },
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

    // ── B ──
    const config = async () => (await request(fx.appPort, 'GET', '/api/status', null, fx.token)).json.config;
    const settings = async tab => { await q(`(document.querySelector('#openSettingsBtn').click(), true)`); await q(`(document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')), document.querySelector('#settingsTabs button[data-stab="${tab}"]').click(), true)`); await sleep(500); };
    const shut = () => q(`document.querySelector('#settingsModal').classList.contains('hidden')`), asked = () => q(`[...document.querySelectorAll('.modal-backdrop.dynamic .modal')].at(-1)?.innerText || ''`);
    const choose = key => q(`([...document.querySelectorAll('.modal-backdrop.dynamic .modal-foot button')].find(b => b.textContent === ${JSON.stringify(zh[key])}).click(), true)`);
    const KEY = '#providersList input[type="password"]', ADDRESS = '#providersList [data-prov-field="baseUrl"]', CLOSE = '#settingsModal [data-close-modal]';
    const retype = async (css, text) => { await click(css); await q(`(document.querySelector(${JSON.stringify(css)}).select(), true)`); await type(text); };
    const onDisk = () => JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).providers.find(p => p.id === 'fake');
    await settings('providers'); await until(`document.querySelector('${KEY}') ? 1 : null`);
    await retype(KEY, 'the-new-key'); await click(CLOSE); await sleep(300);
    ok(!await shut() && (await asked()).includes(zh['settings.unsaved.title']), `B1 a new key typed, then "Close": the window stays and asks (${JSON.stringify((await asked()).slice(0, 60))})`);
    await fx.escape(); await sleep(300);
    ok(!await shut() && await asked() === '' && await q(`document.querySelector('${KEY}').value`) === 'the-new-key', 'B2 Esc goes back to it, nothing is lost');
    await click(CLOSE); await sleep(300); await choose('settings.unsaved.save');
    const saved = await until(`document.querySelector('#settingsModal').classList.contains('hidden') ? 1 : null`, 300);
    ok(Boolean(saved) && onDisk().apiKey === 'the-new-key', `B3 "save and close" has saved it (${JSON.stringify([saved, onDisk().apiKey])})`);
    const address = onDisk().baseUrl;
    await settings('providers'); await until(`document.querySelector('${ADDRESS}') ? 1 : null`);
    await retype(ADDRESS, address + '/new'); await click(CLOSE); await sleep(300); await choose('settings.unsaved.save');
    const why = await until(`document.querySelector('#toastTray .toast.err')?.innerText || null`, 300); await sleep(300);
    ok(Boolean(why) && !await shut() && await q(`document.querySelector('${ADDRESS}').value`) === address + '/new' && onDisk().baseUrl === address, `B4 saving is refused (a new address needs its key again): the window stays, with the words in it (${JSON.stringify(String(why).slice(0, 40))})`);
    await click(CLOSE); await sleep(300); await choose('settings.unsaved.discard'); await sleep(300);
    const gone = await shut(); await settings('providers');
    ok(gone && Boolean(await until(`document.querySelector('${ADDRESS}')?.value === ${JSON.stringify(address)} ? 1 : null`, 60)), 'B4b "close without saving" closes, and the old value stands there again');
    await click(CLOSE); await sleep(300);
    ok(await shut() && await asked() === '', 'B5 with nothing typed nobody is asked');
    // A field that saves itself, left by Esc in the middle of typing.
    await settings('limits'); await retype('#cfgTurnIdleMinutes', '17'); await fx.escape();
    let idle = 0; for (let i = 0; i < 100 && idle !== 1020000; i++) { idle = (await config()).turnIdleTimeoutMs; await sleep(100); }
    ok(await shut() && idle === 1020000, `B6 a number still being typed when Esc closes the window is saved (${idle})`);
    await settings('steward'); await q(`(document.querySelector('#cfgStewardScheduleNewBtn')?.click(), true)`); await sleep(500);
    if (await q(`!document.querySelector('#cfgStewardScheduleForm').hidden`)) {
      await retype('#cfgStewardScheduleTitle', 'Friday report'); await fx.escape(); await sleep(300);
      ok(!await shut() && (await asked()).includes(zh['settings.unsaved.title']), 'B7 the same for a half-written scheduled task');
      await choose('settings.unsaved.discard'); await sleep(300);
      ok(await shut() && await q(`document.querySelector('#cfgStewardScheduleTitle').value`) === '', 'B8 and when somebody says so it closes, and the words are gone');
    } else ok(false, 'B7 the form for a new scheduled task did not open');
    // An editor on a tab one has left since: "back to it" leads there, and the words still stand in it.
    await q(`(localStorage.setItem('wcw.templates', JSON.stringify([{ name: 'Mine', text: 'Some words' }])), true)`);
    await settings('skills'); await until(`document.querySelector('#stab-skills .setskill-edit-btn') ? 1 : null`, 100); await q(`(document.querySelector('#stab-skills .setskill-edit-btn').click(), true)`); await sleep(300);
    const NAME = '#stab-skills .setskill-edit .setskill-input';
    await retype(NAME, 'My own words'); await q(`(document.querySelector('#settingsTabs button[data-stab="basic"]').click(), true)`); await sleep(300);
    await click(CLOSE); await sleep(300); await choose('settings.unsaved.back'); await sleep(700);
    ok(!await shut() && await q(`document.querySelector('#stab-skills').classList.contains('active') && document.querySelector(${JSON.stringify(NAME)})?.value`) === 'My own words', 'B9 "back to it" leads to the editor, and nothing in it is lost');
    await click(CLOSE); await sleep(300); await choose('settings.unsaved.discard'); await sleep(300);
    ok(await shut(), 'B10 and without saving it closes');
    ok(!fx.exceptions.length, 'C1 nothing broke meanwhile — ' + fx.exceptions.join(' | '));
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
