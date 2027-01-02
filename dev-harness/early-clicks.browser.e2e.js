'use strict';
const fs = require('fs'), path = require('path');
// What somebody clicks, types and sends before the page listens (public/js/early.js). The scripts are held back here, so it is early for
// certain: with real mouse and keys, then the page may go on. One case runs on a page slowed down twentyfold instead.
// Who decides about a sentence that was sent meanwhile: public/js/page-start.js.
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, request, sleep } = require('./lib/browser-fixture');
const t = createRunner('EARLY CLICKS'), { ok } = t;

(async () => {
  let fx;
  try {
    const asked = [];
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-early-', width: 1400, height: 900, config: { newLook: false, stewardEnabledV1: true, stewardThreadBriefV1: false },
      provider: ctx => { const last = ctx.messages.filter(m => m.role === 'user').at(-1); if (ctx.body.tools?.length) asked.push(JSON.stringify(last?.content || '')); ctx.text('Answer.'); ctx.stop(); } });
    const { cdp, evaluate: q, waitForEval: until } = fx;
    const threads = async () => (await request(fx.appPort, 'GET', '/api/sessions', null, fx.token)).json.sessions.map(row => row.id);
    const box = () => q(`document.querySelector('#promptInput').value`), mode = () => q(`document.documentElement.dataset.shellMode`), open = () => q(`localStorage.getItem('wcw.lastSession')`);
    const click = async css => {
      const at = await q(`(() => { const r = document.querySelector(${JSON.stringify(css)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    };
    const type = async text => { await click('#promptInput'); await cdp.send('Input.insertText', { text }); };
    const waits = css => q(`document.querySelector(${JSON.stringify(css)}).getAttribute('aria-busy') === 'true'`);
    const address = await q('location.href');
    let held = [], hold = null, broken = '';
    cdp.on('Fetch.requestPaused', p => { if (broken && new URL(p.request.url).pathname === broken) void cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 500, body: Buffer.from('{"ok":false,"error":"broken"}').toString('base64') }).catch(() => {}); else if (hold && hold(p.request)) held.push(p.requestId); else void cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); });
    const go = requestId => cdp.send('Fetch.continueRequest', { requestId }).catch(() => {});
    const letGo = async () => { hold = null; for (const id of held.splice(0)) await go(id); };
    const askedFor = async n => { for (let i = 0; i < 300 && asked.length < n; i++) await sleep(50); };
    const holding = async n => { for (let i = 0; i < 200 && held.length < n; i++) await sleep(50); };
    const SCRIPTS = '*/app.js', THREAD = '*/api/sessions/sess_*';
    // A new page whose requests of this kind do not come back yet. ready: what stands there already.
    async function heldBack({ view = 'classic', draft = '', of = '', what = SCRIPTS, which = () => true, ready = `document.querySelector('#sendBtn')` }) {
      await q(`(() => { localStorage.setItem('wcw.shellMode', '${view}'); localStorage.${of ? `setItem('wcw.drafts', ${JSON.stringify(JSON.stringify({ [of]: draft }))})` : `removeItem('wcw.drafts')`}; document.querySelector('#toastTray').textContent = ''; localStorage.${draft ? `setItem('wcw.draft', ${JSON.stringify(draft)})` : `removeItem('wcw.draft')`}; return true; })()`);
      // The old page goes first: what it still asks for would be counted as well.
      hold = null; await cdp.send('Page.navigate', { url: 'about:blank' }); await until(`location.href === 'about:blank' ? 1 : null`);
      held = []; hold = which;
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: what }] });
      await cdp.send('Page.navigate', { url: address });
      if (!await until(`location.href !== 'about:blank' && ${ready} ? 1 : null`)) throw new Error('the page did not come');
      if (what === SCRIPTS && await q(`Boolean(document.querySelector('#sendBtn').onclick)`)) throw new Error('not early: the page listens already');
    }
    const listens = async () => { await letGo(); if (!await until(`typeof document.querySelector('#newSessionBtn').onclick === 'function' && !document.querySelector('.early-held') ? 1 : null`)) throw new Error('the page never listened'); };
    const toast = () => until(`document.querySelector('#toastTray')?.textContent.includes(${JSON.stringify(ZH)}) ? 1 : null`, 100);
    const ZH = require('../ruyi-workbench/app/public/locales/zh-CN.json')['composer.notSentYet'];

    // ── The switch of the view, and other buttons ──
    await heldBack({ view: 'steward' });
    await click('#lensSeg [data-lens="classic"]');
    ok(await waits('#lensSeg [data-lens="classic"]'), 'E1a the button shows that it waits');
    await listens();
    ok(Boolean(await until(`document.documentElement.dataset.shellMode === 'classic' && !document.documentElement.dataset.vt ? 1 : null`, 200)) && await q(`localStorage.getItem('wcw.shellMode')`) === 'classic', 'E1b the click on "workbench" counts once the page listens, and is kept');
    await heldBack({ view: 'classic' });
    await click('#lensSeg [data-lens="steward"]'); await click('#lensSeg [data-lens="classic"]'); await click('#lensSeg [data-lens="steward"]');
    await listens();
    ok(Boolean(await until(`document.documentElement.dataset.shellMode === 'steward' && !document.documentElement.dataset.vt ? 1 : null`, 200)), 'E2 three clicks to and fro: the last one counts');
    await heldBack({ view: 'classic' });
    await click('#appGearBtn'); await click('#appGearBtn');
    await listens();
    ok(Boolean(await until(`document.querySelector('#appGearBtn').getAttribute('aria-expanded') === 'true' ? 1 : null`, 100)), 'E3 a button pressed again because nothing happened is pressed once: the menu is open');

    // ── A new thread ──
    await heldBack({ view: 'classic', draft: 'an old draft' });
    for (let i = 0; i < 3; i++) await click('#newSessionBtn');
    await type('words for it');
    await listens(); await until(`localStorage.getItem('wcw.lastSession') ? 1 : null`); await sleep(400);
    const made = await threads();
    ok(made.length === 1, `E4a "new thread" pressed three times makes one thread (${made.length})`);
    ok((await box()).includes('words for it'), `E4b and the words typed meanwhile are in its box (${JSON.stringify(await box())})`);
    const A = made[0];
    await heldBack({ view: 'classic', draft: 'an old draft', of: A }); asked.length = 0;
    await click('#newSessionBtn'); await type('words for it'); await fx.enter();
    await listens(); await askedFor(1); await sleep(400);
    ok(asked.length === 1 && asked[0].includes('words for it') && !asked[0].includes('old draft') && (await threads()).length === 2 && await open() !== A, `E4c "new thread", words and Enter: they go into the new thread, once, without the draft of the old one (${JSON.stringify(asked)})`);
    ok(await q(`JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[${JSON.stringify(A)}] || ''`) === 'an old draft', 'E4d and that draft is still with its thread');
    const onlyA = async () => { for (const id of await threads()) if (id !== A) await request(fx.appPort, 'DELETE', '/api/sessions/' + id, null, fx.token); await q(`(localStorage.setItem('wcw.lastSession', ${JSON.stringify(A)}), true)`); };
    await onlyA(); asked.length = 0;
    await heldBack({ view: 'classic' });
    await type('for the old one'); await fx.enter(); await click('#newSessionBtn');
    await listens(); await until(`window.state.currentSession && window.state.currentSession.id !== ${JSON.stringify(A)} ? 1 : null`); await sleep(500);
    ok(!asked.length && Boolean(await toast()) && await box() === 'for the old one', `E4e the other way round, first Enter and then "new thread": not sent, the words are there (${JSON.stringify([await box(), asked.length])})`);
    await onlyA();
    await heldBack({ view: 'steward' });
    await click('#newSessionBtn');
    await listens();
    ok(Boolean(await until(`document.querySelector('#stewardComposer, .steward-composer')?.textContent.includes(${JSON.stringify(require('../ruyi-workbench/app/public/locales/zh-CN.json')['rail.newTask'])}) ? 1 : null`, 100)) && (await threads()).length === 1, 'E5 in the steward\'s view it gets the box ready for something new');

    // ── Words ──
    await heldBack({ view: 'classic', draft: 'an old draft' });
    await type('new words');
    await listens(); await sleep(600);
    ok(await box() === 'an old draft\nnew words', `E6a an old draft does not take the place of what was typed (${JSON.stringify(await box())})`);
    await q('(window.__old = true, location.reload(), true)').catch(() => {}); await until(`!window.__old && typeof document.querySelector('#sendBtn')?.onclick === 'function' ? 1 : null`); await sleep(600);
    ok((await box()).includes('new words'), 'E6b and they are kept: after another reload they are still there');
    await heldBack({ view: 'classic', draft: 'an old draft' });
    await click('#promptInput'); await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    await listens(); await sleep(300);
    const during = await box();
    await cdp.send('Input.insertText', { text: '你好' }); await sleep(500);
    ok(during === 'ni' && (await box()).includes('an old draft') && (await box()).endsWith('你好'), `E7 in the middle of a syllable the box is left alone, and the old draft joins afterwards (${JSON.stringify([during, await box()])})`);

    // The same with a draft that belongs to the thread of last time, and that thread comes only after the syllable.
    await heldBack({ view: 'classic', draft: 'an old draft', of: A });
    await click('#promptInput'); await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: SCRIPTS }, { urlPattern: THREAD }] }); hold = one => /\/sess_/.test(one.url);
    for (const id of held.splice(0)) await go(id);
    await holding(1); await cdp.send('Input.insertText', { text: '你好' }); await sleep(400);
    const alone = await box(); await letGo(); await until(`window.state.currentSession ? 1 : null`); await sleep(400);
    ok(alone === 'an old draft\n你好' && await box() === alone, `E7a also when the thread it belongs to comes later (${JSON.stringify([alone, await box()])})`);
    await heldBack({ view: 'classic', draft: 'an old draft', of: A });
    await click('#newSessionBtn'); await click('#promptInput'); await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    await listens(); await until(`window.state.currentSession && window.state.currentSession.id !== ${JSON.stringify(A)} ? 1 : null`); await sleep(400);
    await cdp.send('Input.insertText', { text: '你好' }); await sleep(500);
    ok(await box() === '你好' && await q(`JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[${JSON.stringify(A)}] || ''`) === 'an old draft', `E7b in a new thread it does not join: it stays with its own (${JSON.stringify(await box())})`);
    await onlyA();
    await heldBack({ view: 'classic', draft: 'an old draft' });
    await q(`(document.querySelector('#promptInput').value = 'an old draft', true)`);   // as a browser does that puts the text back itself
    await click('#promptInput'); await q(`(document.querySelector('#promptInput').setSelectionRange(12, 12), true)`);
    for (let i = 0; i < 6; i++) for (const kind of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type: kind, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    await listens(); await sleep(400);
    ok(await box() === 'an old', `E7c text the browser had put back and somebody shortened does not come back (${JSON.stringify(await box())})`);

    // The scripts run, the texts of the language are still on their way: the page does not listen yet, but the box is already
    // watched for drafts. A pause longer than the one after which typed words reach the disk.
    for (const [name, mine] of [['of the thread of last time', true], ['that belongs to no thread', false]]) {
      await heldBack({ view: 'classic', draft: 'an old draft', of: mine ? A : '', what: '*/locales/*', ready: `Boolean(window.state) && document.querySelector('#sendBtn')` });
      await holding(1); await type('new words'); await sleep(1300);
      const early1 = await q(`[localStorage.getItem('wcw.draft'), Boolean(document.querySelector('#sendBtn').onclick)]`);
      await listens(); await until(`window.state.currentSession ? 1 : null`); await sleep(600);
      const now = await q(`[document.querySelector('#promptInput').value, localStorage.getItem('wcw.draft'), JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[${JSON.stringify(A)}] || '']`);
      const both = 'an old draft\nnew words';
      ok(early1[0] === 'an old draft' && !early1[1] && now.every(one => one === both), `E6c a pause while the texts are still loading: the old draft ${name} is not written over (${JSON.stringify([early1, now])})`);
    }

    // ── Two switches whose state nobody knows yet, and a file ──
    await heldBack({ view: 'steward' });
    const off = () => q(`[document.querySelector('#stewardStopBtn').disabled, document.querySelector('#agentTeamBtn').disabled]`), early2 = await off();
    await click('#stewardStopBtn');
    const { root } = await cdp.send('DOM.getDocument'), { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileInput' });
    const note = path.join(fx.work, 'note.txt'); fs.writeFileSync(note, 'A note.');
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [note] });
    await listens(); const file = await until(`window.state.attachments.some(one => one.name === 'note.txt') ? 1 : null`, 200);
    await until(`!document.querySelector('#agentTeamBtn').disabled ? 1 : null`, 100); await sleep(400);
    ok(early2.every(Boolean) && (await off()).every(one => one === false) && (await request(fx.appPort, 'GET', '/api/steward/state', null, fx.token)).json.stopped !== true, `E7d "stop the steward" and "Agent team" cannot be pressed before the page listens, and can afterwards (${JSON.stringify([early2, await off()])})`);
    ok(Boolean(file), 'E7e a file chosen early is attached');

    // ── Sending ──
    const last = A; asked.length = 0;
    for (const [name, press] of [['the button', () => click('#sendBtn')], ['Enter', () => fx.enter()]]) {
      await heldBack({ view: 'classic' });
      await type('send this'); await press();
      ok(await waits('#sendBtn'), `E8a ${name}: "send" shows that it waits`);
      await listens();
      ok(Boolean(await toast()) && await box() === 'send this' && await open() === last && !asked.length, `E8b ${name}: the thread of last time was opened, so nothing is sent; the words are in the box and the page says so (${JSON.stringify([await box(), asked])})`);
    }
    await heldBack({ view: 'classic' });
    await type('send this'); await fx.enter(); await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    await listens(); await until(`window.state.currentSession ? 1 : null`); await cdp.send('Input.insertText', { text: '你' }); await sleep(500);
    ok(!asked.length && await box() === 'send this你' && Boolean(await toast()), `E8c Enter, and in the middle of the next word when the page is ready: nothing is sent (${JSON.stringify([await box(), asked])})`);
    // The scripts run, but the thread of last time is not there yet.
    await heldBack({ view: 'classic', what: THREAD, ready: `typeof document.querySelector('#sendBtn')?.onclick === 'function'` });
    await type('send this too'); await click('#sendBtn'); await sleep(500);
    const sent = [await box(), asked.length, (await threads()).length, held.length, await q(`window.state.currentSession?.id || ''`), last];
    ok(sent[0] === 'send this too' && !sent[1] && sent[2] === 1, `E9a sent while that thread is still being fetched: not sent into another one (${JSON.stringify(sent)})`);
    await letGo();
    const said = await toast(), now = [await box(), await open() === last, asked.length];
    ok(Boolean(said) && JSON.stringify(now) === '["send this too",true,0]', `E9b and then the words are in the box of the thread that is open, and the page says so (${JSON.stringify([said, ...now])})`);
    await click('#sendBtn');
    for (let i = 0; i < 200 && !asked.length; i++) await sleep(50);
    ok(asked.length === 1 && asked[0].includes('send this too') && Boolean(await until(`document.querySelector('#promptInput').value === '' ? 1 : null`, 100)), 'E9c pressed again it goes, once');

    // ── A thread in the list, while the one of last time is still coming ──
    asked.length = 0;
    const other = (await request(fx.appPort, 'POST', '/api/sessions', { title: 'The other one', cwd: fx.work }, fx.token)).json.session.id;
    await q(`(localStorage.setItem('wcw.lastSession', ${JSON.stringify(last)}), true)`);
    await heldBack({ view: 'classic', what: THREAD, which: request_ => request_.url.includes(last), ready: `document.querySelector('#sidebar')?.textContent.includes('The other one')` });
    await holding(1); await type('for whom?'); await click('#sendBtn');
    const row = `[...document.querySelectorAll('#sidebar *')].filter(n => n.textContent.trim() === 'The other one' && n.getBoundingClientRect().height > 0).at(-1)`;
    const pick = async what => { const at = await q(`(() => { const r = ${what}.getBoundingClientRect(); return { x: r.x + 5, y: r.y + r.height / 2 }; })()`); for (const kind of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type: kind, x: at.x, y: at.y, button: 'left', clickCount: 1 }); };
    await pick(row);
    await sleep(500); await letGo(); await sleep(800);
    ok(await open() === other, 'E10a a click on a thread wins over the one that was being opened');
    ok(Boolean(await toast()) && !asked.length && await box() === 'for whom?' && (await threads()).length === 2, `E10b and a sentence sent before that click is not sent, neither there nor into a new thread (${JSON.stringify([await box(), asked.length, (await threads()).length])})`);
    // The other one was asked for, and its answer comes last of all.
    await q(`(localStorage.setItem('wcw.lastSession', ${JSON.stringify(last)}), true)`);
    await heldBack({ view: 'classic', what: THREAD, ready: `document.querySelector('#sidebar')?.textContent.includes('The other one')` });
    await holding(1); await type('for whom?'); await click('#sendBtn'); await pick(row); await holding(2);
    const [first, ...rest] = held.splice(0); await go(first);
    await sleep(700); const between = [rest.length, asked.length, (await threads()).length]; held = rest; await letGo(); await until(`window.state.currentSession ? 1 : null`); await sleep(400);
    ok(JSON.stringify(between) === '[1,0,2]' && await open() === other && !asked.length && (await box()).includes('for whom?'), `E10c nor when that thread takes longer to come than the start (${JSON.stringify([between, await box()])})`);

    // First the click, then the sentence: it was meant for that thread, but nobody has seen it yet.
    await q(`(localStorage.setItem('wcw.lastSession', ${JSON.stringify(last)}), true)`);
    await heldBack({ view: 'classic', what: THREAD, ready: `document.querySelector('#sidebar')?.textContent.includes('The other one')` });
    await holding(1); await type('for whom?'); await pick(row); await holding(2); await click('#sendBtn');
    const [one, ...others] = held.splice(0); await go(one);
    await sleep(700); const meanwhile = [others.length, asked.length, (await threads()).length]; held = others; await letGo(); await until(`window.state.currentSession ? 1 : null`); await sleep(400);
    ok(JSON.stringify(meanwhile) === '[1,0,2]' && await open() === other && !asked.length && (await box()).includes('for whom?') && (await threads()).length === 2, `E10d and first the click, then the sentence: no new thread either (${JSON.stringify([meanwhile, await box(), await open() === other, asked, (await threads()).length])})`);

    // ── Nothing there yet: the sentence begins the first thread ──
    for (const id of await threads()) await request(fx.appPort, 'DELETE', '/api/sessions/' + id, null, fx.token);
    await q(`(localStorage.removeItem('wcw.lastSession'), true)`); asked.length = 0;
    await heldBack({ view: 'classic', draft: 'an old draft' });
    await type('hello'); await fx.enter();
    await listens(); await sleep(800);
    ok(Boolean(await toast()) && !asked.length && await box() === 'an old draft\nhello', `E11a no thread at all, but an old draft came in front of the words: not sent, both are there (${JSON.stringify([await box(), asked])})`);
    await heldBack({ view: 'classic' });
    await type('one'); await fx.enter(); await cdp.send('Input.insertText', { text: ' and half a th' });
    await listens(); await sleep(800);
    ok(Boolean(await toast()) && !asked.length && await box() === 'one and half a th', `E11b nor when somebody went on writing after Enter (${JSON.stringify([await box(), asked])})`);
    await heldBack({ view: 'classic' });
    await type('the very first words'); await fx.enter();
    await listens();
    await askedFor(1);
    ok(asked.length === 1 && asked[0].includes('the very first words') && (await threads()).length === 1, `E11c with no thread at all it is sent when the page is ready, into one new thread (${JSON.stringify([asked.length, (await threads()).length])})`);

    // ── The start breaks off: nobody knows which thread was to be opened ──
    asked.length = 0; await heldBack({ view: 'classic' });
    await type('while it fails'); await click('#sendBtn');
    broken = '/api/sessions'; await cdp.send('Fetch.enable', { patterns: [{ urlPattern: SCRIPTS }, { urlPattern: '*/api/sessions' }] });
    await listens(); await until(`!document.querySelector('#sendBtn').hasAttribute('aria-busy') ? 1 : null`, 200); await sleep(500);
    ok(!asked.length && await box() === 'while it fails' && Boolean(await toast()), `E12 a start that failed sends nothing and says so (${JSON.stringify([await box(), asked.length])})`);
    broken = ''; const before = (await threads()).length;
    // "Try again": the thread of last time is fetched, and what is sent meanwhile waits for that as well. (The card covers the button.)
    hold = () => true; await cdp.send('Fetch.enable', { patterns: [{ urlPattern: THREAD }] });
    await q(`(document.querySelector('#toastTray').textContent = '', true)`); await click('.boot-retry'); await holding(1);
    await q(`(document.querySelector('#promptInput').focus(), true)`); await fx.enter(); await sleep(400); const waiting = await waits('#sendBtn'); await letGo(); await until(`window.state.currentSession ? 1 : null`); await sleep(400);
    ok(waiting && Boolean(await toast()) && !asked.length && (await threads()).length === before && await box() === 'while it fails', `E12b the same while it is tried again (${JSON.stringify([waiting, asked.length, before, (await threads()).length, await box()])})`);

    // ── Slow instead of held ──
    await cdp.send('Fetch.disable');
    const early = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_, me) => { const b = document.querySelector('#lensSeg [data-lens="steward"]'); if (!b || document.readyState === 'loading') return; me.disconnect(); window.__early = !b.onclick; b.click(); }).observe(document, { childList: true, subtree: true }); document.addEventListener('readystatechange', () => document.documentElement?.append(''))` });
    await q(`(localStorage.setItem('wcw.shellMode', 'classic'), true)`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    await q('(window.__old = true, location.reload(), true)').catch(() => {});
    const arrived = await until(`!window.__old && window.__early !== undefined && typeof document.querySelector('#newSessionBtn')?.onclick === 'function' && document.documentElement.dataset.shellMode === 'steward' ? 1 : null`, 1500);
    ok(Boolean(arrived) && await q('window.__early') === true, 'E13 on a page twenty times as slow the first click counts as well');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: early.identifier });
    ok(!fx.exceptions.length, 'E14 nothing broke meanwhile — ' + fx.exceptions.join(' | '));
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
